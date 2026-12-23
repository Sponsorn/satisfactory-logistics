import type { PersistStorage, StorageValue } from 'zustand/middleware';
import { isSameData, mergeChanges } from './mergeChanges';

export interface PersistDatabase {
  read(name: string): Promise<string | null>;
  /**
   * Reads and writes in one transaction, so no other tab can write in between.
   * `change` returns the new value, or `null` to leave the stored one alone.
   */
  update(
    name: string,
    change: (stored: string | null) => string | null,
  ): Promise<void>;
  remove(name: string): Promise<void>;
}

export interface TabChannel {
  /** Tells the other tabs that the stored data changed. */
  announce(): void;
  onAnnounced(listener: () => void): void;
}

/**
 * Synchronous storage for a change whose write may not finish because the page
 * is closing. Each tab has its own entry.
 */
export interface UnsavedJournal {
  onLeave(listener: () => void): void;
  save(text: string): void;
  clear(): void;
  readAll(): { text: string; remove(): void }[];
}

interface JournalEntry<S> {
  base: S | undefined;
  value: StorageValue<S>;
}

export type PersistProblem = 'load' | 'save' | 'newer-version';

export interface TabSafeStorageOptions<S> {
  database: PersistDatabase;
  channel: TabChannel | null;
  journal: UnsavedJournal | null;
  /** Copies what other tabs changed (`base` to `theirs`) into the live store. */
  applyChanges(base: S | undefined, theirs: S): void;
  /** Takes the parts `applyChanges` copies from `theirs`, the rest from `mine`. */
  pickShared(theirs: S, mine: S): S;
  onSaved?(previous: string | null, next: string): void;
  onProblem(problem: PersistProblem, error?: unknown): void;
}

export interface TabSafeStorage<S> extends PersistStorage<S> {
  /**
   * Allows writing. Until then the store holds defaults, and saving those
   * would replace the player's data.
   */
  markHydrated(): void;
}

/**
 * Zustand storage that is safe with several tabs open. Every tab holds the
 * whole state, so each write merges only this tab's changes into what is
 * stored instead of replacing it.
 */
export function createTabSafeStorage<S>(
  options: TabSafeStorageOptions<S>,
): TabSafeStorage<S> {
  const { database, channel, journal } = options;

  let hydrated = false;
  let storageName: string | null = null;
  let storedVersion: number | undefined;
  /** The data this tab and the database last agreed on. */
  let base: S | undefined;
  let pendingWrite: StorageValue<S> | null = null;
  /** The newest change that has not reached the database yet. */
  let unsaved: StorageValue<S> | null = null;
  let pendingRead = false;
  let running: Promise<void> | null = null;

  async function write(name: string, value: StorageValue<S>): Promise<void> {
    const mine = JSON.parse(JSON.stringify(value.state)) as S;
    let merged = mine;
    let previous: string | null = null;
    let next: string | null = null;
    let isOutdated = false;

    await database.update(name, stored => {
      previous = stored;
      if (stored) {
        const theirs = JSON.parse(stored) as StorageValue<S>;
        const theirVersion = theirs.version ?? 0;
        const myVersion = value.version ?? 0;
        if (theirVersion > myVersion) {
          isOutdated = true;
          return null;
        }
        // Data from before a migration has another shape and can't be merged.
        if (theirVersion === myVersion) {
          merged = mergeChanges(base, mine, theirs.state);
          if (isSameData(merged, theirs.state)) return null;
        }
      }
      next = JSON.stringify({ state: merged, version: value.version });
      return next;
    });

    if (isOutdated) {
      options.onProblem('newer-version');
      return;
    }
    storedVersion = value.version;
    base = options.pickShared(merged, mine);
    if (next !== null) {
      channel?.announce();
      options.onSaved?.(previous, next);
    }
    // Applying triggers another save, so comparing the parts that stay separate
    // per tab would loop forever.
    if (!isSameData(base, mine)) options.applyChanges(mine, merged);
  }

  async function readChanges(name: string): Promise<void> {
    const stored = await database.read(name);
    if (!stored) return;
    const theirs = JSON.parse(stored) as StorageValue<S>;
    if (theirs.version !== storedVersion) return;
    const before = base;
    base = before ? options.pickShared(theirs.state, before) : theirs.state;
    if (!isSameData(base, before)) options.applyChanges(before, theirs.state);
  }

  async function run(): Promise<void> {
    while (hydrated && storageName && (pendingWrite || pendingRead)) {
      if (pendingWrite) {
        const value = pendingWrite;
        pendingWrite = null;
        try {
          await write(storageName, value);
          if (unsaved === value) {
            unsaved = null;
            journal?.clear();
          }
        } catch (error) {
          // Keep the change, so the next save includes it.
          pendingWrite ??= value;
          options.onProblem('save', error);
          return;
        }
      } else {
        pendingRead = false;
        try {
          await readChanges(storageName);
        } catch (error) {
          options.onProblem('load', error);
        }
      }
    }
  }

  async function recoverUnsaved(name: string): Promise<void> {
    for (const { text, remove } of journal?.readAll() ?? []) {
      const entry = JSON.parse(text) as JournalEntry<S>;
      let isHandled = false;
      await database.update(name, stored => {
        isHandled = true;
        if (!stored) return JSON.stringify(entry.value);
        const theirs = JSON.parse(stored) as StorageValue<S>;
        if (theirs.version !== entry.value.version) {
          isHandled = false;
          return null;
        }
        const state = mergeChanges(entry.base, entry.value.state, theirs.state);
        return JSON.stringify({ state, version: theirs.version });
      });
      if (isHandled) {
        remove();
        channel?.announce();
      }
    }
  }

  journal?.onLeave(() => {
    if (!unsaved) return;
    const entry: JournalEntry<S> = { base, value: unsaved };
    journal.save(JSON.stringify(entry));
  });

  function start(): Promise<void> {
    running ??= run().finally(() => {
      running = null;
    });
    return running;
  }

  channel?.onAnnounced(() => {
    pendingRead = true;
    void start();
  });

  return {
    markHydrated: () => {
      hydrated = true;
    },
    getItem: async name => {
      storageName = name;
      try {
        await recoverUnsaved(name);
      } catch (error) {
        options.onProblem('save', error);
      }
      const stored = await database.read(name);
      if (!stored) return null;
      const value = JSON.parse(stored) as StorageValue<S>;
      storedVersion = value.version;
      base = value.state;
      // A second copy, because migrations change the state they are given.
      return JSON.parse(stored) as StorageValue<S>;
    },
    setItem: (name, value) => {
      if (!hydrated) return;
      storageName = name;
      pendingWrite = value;
      unsaved = value;
      return start();
    },
    removeItem: name => database.remove(name),
  };
}
