import { get, update } from 'idb-keyval';
import type { StorageValue } from 'zustand/middleware';
import { isSameData } from './mergeChanges';
import type { SharedState } from './sharedState';

const BACKUPS_KEY = 'zustand:persist:backups';
const INTERVAL_MS = 10 * 60 * 1000;
const RECENT_COUNT = 20;
const DAILY_COUNT = 14;

export type BackupReason = 'scheduled' | 'factory-removed' | 'before-restore';

export interface LocalBackup {
  /** ms since epoch */
  savedAt: number;
  reason: BackupReason;
  factoryCount: number;
  /** The stored value as it was, JSON with `state` and `version`. */
  data: string;
}

function parse(data: string): StorageValue<SharedState> {
  return JSON.parse(data);
}

function factoriesOf(data: string): SharedState['factories']['factories'] {
  return parse(data).state?.factories?.factories ?? {};
}

function hasSameFactories(a: string, b: string): boolean {
  return (
    isSameData(factoriesOf(a), factoriesOf(b)) &&
    isSameData(
      parse(a).state?.solvers?.instances,
      parse(b).state?.solvers?.instances,
    )
  );
}

/** Keeps the newest backups, plus the last one of each earlier day. */
export function pruneBackups(newestFirst: LocalBackup[]): LocalBackup[] {
  const days = new Set<string>();
  return newestFirst.filter((backup, index) => {
    const day = new Date(backup.savedAt).toDateString();
    const isLastOfDay = !days.has(day);
    days.add(day);
    return index < RECENT_COUNT || (isLastOfDay && days.size <= DAILY_COUNT);
  });
}

/** Returns the new list, newest first, or `null` when no backup is needed. */
export function addBackup(
  backups: LocalBackup[],
  data: string,
  reason: BackupReason,
  now: number,
): LocalBackup[] | null {
  const latest = backups[0];
  if (latest) {
    if (hasSameFactories(latest.data, data)) return null;
    if (reason === 'scheduled' && now - latest.savedAt < INTERVAL_MS)
      return null;
  }
  const factoryCount = Object.keys(factoriesOf(data)).length;
  if (factoryCount === 0) return null;
  return pruneBackups([
    { savedAt: now, reason, factoryCount, data },
    ...backups,
  ]);
}

export async function listBackups(): Promise<LocalBackup[]> {
  return (await get<LocalBackup[]>(BACKUPS_KEY)) ?? [];
}

/** Returns the newest backup, whether or not this call added it. */
export async function saveBackup(
  data: string,
  reason: BackupReason,
): Promise<LocalBackup | undefined> {
  let newest: LocalBackup | undefined;
  await update<LocalBackup[]>(BACKUPS_KEY, stored => {
    const backups = stored ?? [];
    const updated = addBackup(backups, data, reason, Date.now()) ?? backups;
    newest = updated[0];
    return updated;
  });
  return newest;
}

/** When the newest backup was last known to match the stored factories. */
let backedUpAt = 0;

/** Backs up `previous`, the data a save just replaced, when it is due. */
export async function backUpReplacedData(
  previous: string | null,
  next: string,
): Promise<void> {
  if (!previous) return;
  const kept = factoriesOf(next);
  const isFactoryRemoved = Object.keys(factoriesOf(previous)).some(
    id => !kept[id],
  );
  const now = Date.now();
  if (!isFactoryRemoved && now - backedUpAt < INTERVAL_MS) return;
  const newest = await saveBackup(
    previous,
    isFactoryRemoved ? 'factory-removed' : 'scheduled',
  );
  backedUpAt =
    newest && !hasSameFactories(newest.data, previous) ? newest.savedAt : now;
}
