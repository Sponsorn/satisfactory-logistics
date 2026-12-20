import { loglev } from '@/core/logger/log';
import { useStore } from '@/core/zustand';
import { startSavegameParsing } from '@/recipes/savegame/startSavegameParsing';

// Tab side of scripts/vite-save-watcher.ts: refreshes the map whenever the
// game writes a save. Recipes stay untouched.

const logger = loglev.getLogger('dev:save-watcher');

let latestRun = 0;

async function refreshMap(name: string) {
  const gameId = useStore.getState().games.selected;
  if (!gameId) return;
  const run = ++latestRun;

  const response = await fetch('/__saves/latest');
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const file = new File([await response.blob()], `${name}.sav`);
  const save = await startSavegameParsing(file, undefined, {
    extractInfrastructure: true,
  });
  if (run !== latestRun) return; // A newer save arrived while parsing.

  const store = useStore.getState();
  store.updateGameFromSavegame(gameId, save, { usedNodes: true });
  store.refreshInfrastructure(
    gameId,
    save.infrastructure ?? null,
    save.players,
  );
  logger.info(`Map updated from ${name}`);
}

if (import.meta.hot) {
  import.meta.hot.on('sl-save:new', ({ name }: { name: string }) => {
    refreshMap(name).catch(error =>
      logger.warn(`Could not update the map from ${name}`, error),
    );
  });
}
