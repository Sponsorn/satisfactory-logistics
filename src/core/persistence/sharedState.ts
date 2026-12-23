import type { Factory } from '@/factories/Factory';
import type { Game } from '@/games/Game';
import type { SolverInstance } from '@/solver/store/Solver';
import { mergeChanges } from './mergeChanges';

/**
 * The player's data, which open tabs keep in step. Everything else in the
 * store, such as the selected game or map filters, stays separate per tab.
 */
export interface SharedState {
  factories: { factories: Record<string, Factory> };
  games: { games: Record<string, Game>; selected: string | null };
  solvers: { instances: Record<string, SolverInstance> };
}

/** Returns `live` with the changes between `base` and `theirs` applied. */
export function applySharedChanges<S extends SharedState>(
  live: S,
  base: SharedState | undefined,
  theirs: SharedState,
): S {
  const factories = mergeChanges(
    base?.factories.factories,
    live.factories.factories,
    theirs.factories.factories,
  );
  const games = mergeChanges(
    base?.games.games,
    live.games.games,
    theirs.games.games,
  );
  const instances = mergeChanges(
    base?.solvers.instances,
    live.solvers.instances,
    theirs.solvers.instances,
  );
  if (
    factories === live.factories.factories &&
    games === live.games.games &&
    instances === live.solvers.instances
  )
    return live;

  // The selected game may have been deleted in another tab.
  const { selected } = live.games;
  const isSelectedGone = selected != null && !games[selected];
  return {
    ...live,
    factories: { ...live.factories, factories },
    games: {
      ...live.games,
      games,
      selected: isSelectedGone ? (Object.keys(games)[0] ?? null) : selected,
    },
    solvers: { ...live.solvers, instances },
  };
}

export function pickSharedState<S extends SharedState>(theirs: S, mine: S): S {
  return {
    ...mine,
    factories: { ...mine.factories, factories: theirs.factories.factories },
    games: { ...mine.games, games: theirs.games.games },
    solvers: { ...mine.solvers, instances: theirs.solvers.instances },
  };
}
