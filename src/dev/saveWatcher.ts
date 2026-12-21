import { loglev } from '@/core/logger/log';
import { useStore } from '@/core/zustand';
import { saveUpdateOptions } from '@/games/settings/saveUpdateOptions';
import { startSavegameParsing } from '@/recipes/savegame/startSavegameParsing';

// Tab side of scripts/vite-save-watcher.ts: updates the selected game
// whenever Satisfactory writes a save, as its settings allow.

const logger = loglev.getLogger('dev:save-watcher');

let latestRun = 0;

async function applyNewSave(name: string) {
  const gameId = useStore.getState().games.selected;
  if (!gameId) return;
  const options = () =>
    saveUpdateOptions(useStore.getState().games.games[gameId]?.settings);
  if (!options().map && !options().recipes) return;
  const run = ++latestRun;

  const response = await fetch('/__saves/latest');
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const file = new File([await response.blob()], `${name}.sav`);
  const save = await startSavegameParsing(file, undefined, {
    extractInfrastructure: true,
  });
  if (run !== latestRun) return; // A newer save arrived while parsing.

  // Read again: the settings may have changed while parsing.
  const { map, recipes } = options();
  if (!map && !recipes) return;
  const store = useStore.getState();
  store.updateGameFromSavegame(gameId, save, {
    usedNodes: map,
    defaultRecipes: recipes,
  });
  if (map) {
    store.refreshInfrastructure(
      gameId,
      save.infrastructure ?? null,
      save.players,
    );
  }
  logger.info(`Game updated from ${name}`);
}

if (import.meta.hot) {
  import.meta.hot.on('sl-save:new', ({ name }: { name: string }) => {
    applyNewSave(name).catch(error =>
      logger.warn(`Could not update the game from ${name}`, error),
    );
  });
}
