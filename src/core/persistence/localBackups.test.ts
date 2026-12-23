import { describe, expect, it } from 'vitest';
import { addBackup, type LocalBackup, pruneBackups } from './localBackups';

const MINUTE = 60_000;
const NOON = new Date(2026, 11, 23, 12).getTime();

const data = (...ids: string[]) =>
  JSON.stringify({
    version: 10,
    state: {
      factories: { factories: Object.fromEntries(ids.map(id => [id, { id }])) },
      solvers: { instances: {} },
    },
  });

const backup = (savedAt: number, ...ids: string[]): LocalBackup => ({
  savedAt,
  reason: 'scheduled',
  factoryCount: ids.length,
  data: data(...ids),
});

describe('addBackup', () => {
  it('puts the first backup in an empty list', () => {
    expect(addBackup([], data('a'), 'scheduled', NOON)).toMatchObject([
      { savedAt: NOON, factoryCount: 1 },
    ]);
  });

  it('waits ten minutes between scheduled backups', () => {
    const existing = [backup(NOON, 'a')];
    const next = data('a', 'b');
    expect(
      addBackup(existing, next, 'scheduled', NOON + 9 * MINUTE),
    ).toBeNull();
    expect(
      addBackup(existing, next, 'scheduled', NOON + 10 * MINUTE),
    ).toHaveLength(2);
  });

  it('backs up at once when a factory was removed', () => {
    const existing = [backup(NOON, 'a')];
    expect(
      addBackup(existing, data('a', 'b'), 'factory-removed', NOON + 1),
    ).toHaveLength(2);
  });

  it('skips data that matches the latest backup', () => {
    const existing = [backup(NOON, 'a')];
    expect(
      addBackup(existing, data('a'), 'scheduled', NOON + 60 * MINUTE),
    ).toBeNull();
  });

  it('skips data without factories', () => {
    expect(addBackup([], data(), 'scheduled', NOON)).toBeNull();
  });
});

describe('pruneBackups', () => {
  it('keeps the newest 20 and the last one of each earlier day', () => {
    // Arrange: 30 today, then 2 a day for 20 days before.
    const today = Array.from({ length: 30 }, (_, i) =>
      backup(NOON - i * MINUTE, 'a'),
    );
    const earlier = Array.from({ length: 20 }, (_, i) => {
      const noon = new Date(2026, 11, 22 - i, 12).getTime();
      return [backup(noon, 'last'), backup(noon - MINUTE, 'first')];
    }).flat();

    // Act
    const kept = pruneBackups([...today, ...earlier]);

    // Assert
    expect(kept).toHaveLength(20 + 13);
    expect(kept.slice(20).every(b => b.data === data('last'))).toBe(true);
  });
});
