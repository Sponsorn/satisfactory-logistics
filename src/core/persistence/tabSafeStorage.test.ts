import { describe, expect, it, vi } from 'vitest';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { Factory } from '@/factories/Factory';
import type { Game } from '@/games/Game';
import {
  applySharedChanges,
  pickSharedState,
  type SharedState,
} from './sharedState';
import {
  createTabSafeStorage,
  type PersistDatabase,
  type TabChannel,
  type UnsavedJournal,
} from './tabSafeStorage';

const NAME = 'store';
const VERSION = 10;

type TestState = SharedState & { map: { filter: string } };

function createDatabase(initial: string | null = null) {
  const database = {
    stored: initial,
    failNext: false,
    read: async () => database.stored,
    update: async (
      _name: string,
      change: (stored: string | null) => string | null,
    ) => {
      await Promise.resolve();
      if (database.failNext) {
        database.failNext = false;
        throw new Error('disk full');
      }
      const next = change(database.stored);
      if (next !== null) database.stored = next;
    },
    remove: async () => {
      database.stored = null;
    },
  };
  return database satisfies PersistDatabase & Record<string, unknown>;
}

/** Delivers announcements to every other tab, like a BroadcastChannel. */
function createBus() {
  const listeners: (() => void)[] = [];
  const connect = (): TabChannel => {
    let own: (() => void) | undefined;
    return {
      announce: () => {
        for (const listener of listeners)
          if (listener !== own) setTimeout(listener);
      },
      onAnnounced: listener => {
        own = listener;
        listeners.push(listener);
      },
    };
  };
  return { connect };
}

function createJournals() {
  const entries = new Map<number, string>();
  let nextId = 0;
  const connect = () => {
    const id = nextId++;
    let leave: () => void = () => {};
    const journal: UnsavedJournal = {
      onLeave: listener => {
        leave = listener;
      },
      save: text => entries.set(id, text),
      clear: () => entries.delete(id),
      readAll: () =>
        [...entries].map(([key, text]) => ({
          text,
          remove: () => entries.delete(key),
        })),
    };
    return { journal, leave: () => leave() };
  };
  return { connect, entries };
}

const settle = () => new Promise(resolve => setTimeout(resolve, 20));

const factory = (id: string, amount = 1): Factory => ({
  id,
  name: id,
  inputs: [],
  outputs: [{ resource: 'Desc_Cement_C', amount }],
});

const emptyState = (): TestState => ({
  factories: { factories: {} },
  games: { games: {}, selected: null },
  solvers: { instances: {} },
  map: { filter: 'default' },
});

function savedState(...factories: Factory[]): string {
  const state: TestState = {
    ...emptyState(),
    factories: { factories: Object.fromEntries(factories.map(f => [f.id, f])) },
    games: {
      games: {
        g: {
          id: 'g',
          name: 'Game',
          factoriesIds: factories.map(f => f.id),
          settings: {},
        } as unknown as Game,
      },
      selected: 'g',
    },
  };
  return JSON.stringify({ state, version: VERSION });
}

async function openTab(
  database: PersistDatabase,
  channel: TabChannel | null,
  {
    version = VERSION,
    migrate = (s: unknown) => s as TestState,
    journal = null as UnsavedJournal | null,
  } = {},
) {
  const onProblem = vi.fn();
  const storage = createTabSafeStorage<TestState>({
    database,
    channel,
    journal,
    applyChanges: (base, theirs) =>
      store.setState(live => applySharedChanges(live, base, theirs)),
    pickShared: pickSharedState,
    onProblem,
  });
  const store = create<TestState>()(
    persist(emptyState, {
      name: NAME,
      version,
      storage,
      migrate,
      onRehydrateStorage: () => state => {
        if (state) storage.markHydrated();
      },
    }),
  );
  const add = (item: Factory) =>
    store.setState(s => ({
      factories: { factories: { ...s.factories.factories, [item.id]: item } },
      games: {
        ...s.games,
        games: {
          g: {
            ...s.games.games.g,
            factoriesIds: [...s.games.games.g.factoriesIds, item.id],
          },
        },
      },
    }));
  const markNodesUsed = (...usedNodes: string[]) =>
    store.setState(s => ({
      games: { ...s.games, games: { g: { ...s.games.games.g, usedNodes } } },
    }));
  await settle();
  return { store, add, markNodesUsed, onProblem };
}

const stored = (database: { stored: string | null }): TestState =>
  JSON.parse(database.stored ?? 'null').state;

describe('createTabSafeStorage', () => {
  it('keeps a factory made in one tab when an older tab saves an autosave', async () => {
    // Arrange: no channel, so the older tab never hears about the change.
    const database = createDatabase(savedState(factory('old')));
    const tabA = await openTab(database, null);
    const olderTab = await openTab(database, null);

    // Act
    tabA.add(factory('new'));
    tabA.store.setState(s => ({
      factories: {
        factories: { ...s.factories.factories, old: factory('old', 99) },
      },
    }));
    await settle();
    olderTab.markNodesUsed('node');
    await settle();

    // Assert
    const { factories, games } = stored(database);
    expect(Object.keys(factories.factories)).toEqual(['old', 'new']);
    expect(factories.factories.old.outputs[0].amount).toBe(99);
    expect(games.games.g.factoriesIds).toEqual(['old', 'new']);
    expect(games.games.g.usedNodes).toEqual(['node']);
    expect(olderTab.store.getState().factories.factories.new).toBeDefined();
  });

  it('shows changes from one tab in the others', async () => {
    const database = createDatabase(savedState(factory('old')));
    const bus = createBus();
    const tabA = await openTab(database, bus.connect());
    const tabB = await openTab(database, bus.connect());

    tabA.add(factory('new'));
    await settle();

    expect(tabB.store.getState().factories.factories.new).toBeDefined();
  });

  it('keeps every factory when tabs save at the same moment', async () => {
    // Arrange
    const database = createDatabase(savedState());
    const bus = createBus();
    const tabs = await Promise.all(
      [1, 2, 3].map(() => openTab(database, bus.connect())),
    );

    // Act
    tabs.forEach((tab, i) => {
      tab.add(factory(`first-${i}`));
      tab.add(factory(`second-${i}`));
    });
    await settle();

    // Assert
    expect(Object.keys(stored(database).factories.factories)).toHaveLength(6);
    for (const tab of tabs)
      expect(
        Object.keys(tab.store.getState().factories.factories),
      ).toHaveLength(6);
  });

  it('does not bring back a factory deleted in another tab', async () => {
    // Arrange
    const database = createDatabase(savedState(factory('a'), factory('b')));
    const tabA = await openTab(database, null);
    const olderTab = await openTab(database, null);

    // Act
    tabA.store.setState(s => ({
      factories: { factories: { b: s.factories.factories.b } },
    }));
    await settle();
    olderTab.markNodesUsed('node');
    await settle();

    // Assert
    expect(Object.keys(stored(database).factories.factories)).toEqual(['b']);
  });

  it('leaves view settings separate per tab without undoing them', async () => {
    // Arrange
    const database = createDatabase(savedState());
    const bus = createBus();
    const tabA = await openTab(database, bus.connect());
    const tabB = await openTab(database, bus.connect());

    // Act
    tabA.store.setState({ map: { filter: 'coal' } });
    await settle();
    tabB.add(factory('new'));
    await settle();

    // Assert
    expect(tabB.store.getState().map.filter).toBe('default');
    expect(stored(database).map.filter).toBe('coal');
  });

  it('never saves defaults when loading fails', async () => {
    // Arrange
    const before = savedState(factory('old')).replace('10}', '9}');
    const database = createDatabase(before);
    const tab = await openTab(database, null, {
      migrate: () => {
        throw new Error('bad migration');
      },
    });

    // Act
    tab.store.setState({ map: { filter: 'coal' } });
    await settle();

    // Assert
    expect(database.stored).toBe(before);
  });

  it('saves migrated data', async () => {
    const database = createDatabase(
      savedState(factory('old')).replace('10}', '9}'),
    );
    const tab = await openTab(database, null);
    tab.add(factory('new'));
    await settle();
    expect(JSON.parse(database.stored ?? '').version).toBe(VERSION);
    expect(Object.keys(stored(database).factories.factories)).toHaveLength(2);
  });

  it('refuses to overwrite data from a newer version of the app', async () => {
    // Arrange
    const database = createDatabase(savedState(factory('old')));
    const tab = await openTab(database, null);
    const newer = savedState(factory('new')).replace('10}', '11}');
    database.stored = newer;

    // Act
    tab.add(factory('mine'));
    await settle();

    // Assert
    expect(database.stored).toBe(newer);
    expect(tab.onProblem).toHaveBeenCalledWith('newer-version');
  });

  it('recovers a change made just before the page closed', async () => {
    // Arrange: the closing tab never gets to finish its write.
    const database = createDatabase(savedState(factory('old')));
    const journals = createJournals();
    const closing = journals.connect();
    const tab = await openTab(
      { ...database, read: database.read, update: () => new Promise(() => {}) },
      null,
      { journal: closing.journal },
    );

    // Act
    tab.add(factory('new'));
    closing.leave();
    const reopened = await openTab(database, null, {
      journal: journals.connect().journal,
    });

    // Assert
    expect(reopened.store.getState().factories.factories.new).toBeDefined();
    expect(Object.keys(stored(database).factories.factories)).toHaveLength(2);
    expect(journals.entries.size).toBe(0);
  });

  it('sets nothing aside when everything is saved', async () => {
    const journals = createJournals();
    const own = journals.connect();
    const tab = await openTab(createDatabase(savedState()), null, {
      journal: own.journal,
    });
    tab.add(factory('new'));
    await settle();
    own.leave();
    expect(journals.entries.size).toBe(0);
  });

  it('drops what it set aside when the page stays open after all', async () => {
    const database = createDatabase(savedState());
    const journals = createJournals();
    const own = journals.connect();
    const tab = await openTab(database, null, { journal: own.journal });
    tab.add(factory('new'));
    own.leave();
    expect(journals.entries.size).toBe(1);
    await settle();
    expect(journals.entries.size).toBe(0);
  });

  it('reports a failed save and includes the change in the next one', async () => {
    // Arrange
    const database = createDatabase(savedState());
    const tab = await openTab(database, null);
    database.failNext = true;

    // Act
    tab.add(factory('first'));
    await settle();
    tab.add(factory('second'));
    await settle();

    // Assert
    expect(tab.onProblem).toHaveBeenCalledWith('save', expect.any(Error));
    expect(Object.keys(stored(database).factories.factories)).toHaveLength(2);
  });
});
