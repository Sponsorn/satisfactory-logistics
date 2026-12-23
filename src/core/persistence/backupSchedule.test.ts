import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const MINUTE = 60_000;
const START = new Date(2026, 11, 23, 12).getTime();

const database = new Map<string, unknown>();
vi.mock('idb-keyval', () => ({
  get: async (key: string) => database.get(key),
  update: async (key: string, change: (stored: unknown) => unknown) => {
    database.set(key, change(database.get(key)));
  },
}));

const data = (...ids: string[]) =>
  JSON.stringify({
    version: 10,
    state: {
      factories: { factories: Object.fromEntries(ids.map(id => [id, { id }])) },
      solvers: { instances: {} },
    },
  });

/** A page load starts with fresh module state, but the same database. */
async function openPage() {
  vi.resetModules();
  return import('./localBackups');
}

describe('backUpReplacedData', () => {
  beforeEach(() => {
    database.clear();
    vi.useFakeTimers({ now: START });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('counts ten minutes from the last backup, not from a page reload', async () => {
    // Arrange: a backup at 0:00, then a reload and an edit at 0:06.
    const firstPage = await openPage();
    await firstPage.backUpReplacedData(data('a'), data('a', 'b'));
    vi.setSystemTime(START + 6 * MINUTE);
    const page = await openPage();
    await page.backUpReplacedData(data('a', 'b'), data('a', 'b', 'c'));
    expect(await page.listBackups()).toHaveLength(1);

    // Act
    vi.setSystemTime(START + 11 * MINUTE);
    await page.backUpReplacedData(
      data('a', 'b', 'c'),
      data('a', 'b', 'c', 'd'),
    );

    // Assert
    const backups = await page.listBackups();
    expect(backups.map(b => b.factoryCount)).toEqual([3, 1]);
  });

  it('makes one backup per ten minutes when several tabs save', async () => {
    const tabs = [await openPage(), await openPage(), await openPage()];
    for (const tab of tabs)
      await tab.backUpReplacedData(data('a'), data('a', 'b'));
    vi.setSystemTime(START + 11 * MINUTE);
    for (const tab of tabs)
      await tab.backUpReplacedData(data('a', 'b'), data('a', 'b', 'c'));
    expect(await tabs[0].listBackups()).toHaveLength(2);
  });
});
