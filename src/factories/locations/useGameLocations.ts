import { useShallowStore } from '@/core/zustand';
import { listLocations } from './factoryLocations';

/** Locations used in the selected game. */
export function useGameLocations(): string[] {
  return useShallowStore(state => {
    const ids = state.games.games[state.games.selected ?? '']?.factoriesIds;
    return listLocations(
      (ids ?? []).map(id => state.factories.factories[id]).filter(Boolean),
    );
  });
}
