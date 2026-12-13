import { useMemo } from 'react';
import { useStore } from '@/core/zustand';
import { ownedAlternateIds } from './ownedAlternates';

export function useOwnedAlternates(): Set<string> | null {
  const allowedRecipes = useStore(
    state => state.games.games[state.games.selected ?? '']?.allowedRecipes,
  );
  return useMemo(() => ownedAlternateIds(allowedRecipes), [allowedRecipes]);
}
