import type { RootState } from '@/core/zustand';
import { createActions } from '@/core/zustand-helpers/actions';
import {
  listLocations,
  normalizeLocation,
  setFactoryLocation,
} from './factoryLocations';

/** Renames in the selected game. An existing name merges the two locations. */
export function renameLocationInState(
  state: RootState,
  from: string,
  to: string,
): void {
  const ids = state.games.games[state.games.selected ?? '']?.factoriesIds ?? [];
  const factories = ids
    .map(id => state.factories.factories[id])
    .filter(Boolean);
  const others = listLocations(factories).filter(it => it !== from);
  const next = normalizeLocation(to, others);
  if (!next) return;

  for (const factory of factories)
    if (factory.location === from) setFactoryLocation(factory, next);
  if (state.factoryView.filterLocation === from)
    state.factoryView.filterLocation = next;
}

export const locationActions = createActions({
  renameLocation: (from: string, to: string) => state =>
    renameLocationInState(state, from, to),
});
