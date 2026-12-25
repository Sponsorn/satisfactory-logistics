import { notifications } from '@mantine/notifications';
import { v4 } from 'uuid';
import { loglev } from '@/core/logger/log';
import { useStore } from '@/core/zustand';
import { isSerializedFactory } from '@/games/store/gameFactoriesActions';
import type { ParsedSatisfactorySave } from '@/recipes/savegame/ParseSavegameMessages';

// Tab side of the dev-only MCP bridge (scripts/vite-mcp-bridge.ts). Uses the same
// store actions as the UI, so imported factories behave like hand-made ones.

const logger = loglev.getLogger('dev:mcp-bridge');

const REQUEST_EVENT = 'sl-mcp:request';
const RESPONSE_EVENT = 'sl-mcp:response';

interface BridgeRequest {
  id: string;
  method: string;
  params: Record<string, unknown>;
}

// Kept per tab across reloads, so the bridge can send each request to the tab
// the player used last.
const LAST_ACTIVE_KEY = 'sl-mcp:last-active';

function markActive() {
  sessionStorage.setItem(LAST_ACTIVE_KEY, String(Date.now()));
}

function lastActiveAt(): number {
  if (document.hasFocus()) markActive();
  return Number(sessionStorage.getItem(LAST_ACTIVE_KEY)) || 0;
}

type Handler = (params: Record<string, unknown>) => unknown;

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(v => typeof v === 'string');
}

function selectedGame() {
  const state = useStore.getState();
  const gameId = state.games.selected;
  const game = gameId ? state.games.games[gameId] : undefined;
  if (!gameId || !game) throw new Error('No game is selected in the planner');
  return { gameId, game };
}

function factoryUrl(factoryId: string): string {
  return `${window.location.origin}/factories/${factoryId}/calculator`;
}

// The data router listens to popstate; a full reload could race the async
// IndexedDB write of the factory we just added.
function navigateTo(path: string) {
  window.history.pushState(null, '', path);
  window.dispatchEvent(new PopStateEvent('popstate'));
}

const handlers: Record<string, Handler> = {
  status: () => {
    const { gameId, game } = selectedGame();
    return {
      gameId,
      gameName: game.name,
      factoryCount: game.factoriesIds.length,
      allowedRecipeCount: game.allowedRecipes?.length ?? null,
      url: window.location.href,
      lastActiveAt: lastActiveAt(),
    };
  },

  listFactories: () => {
    const { game } = selectedGame();
    const { factories } = useStore.getState().factories;
    return game.factoriesIds
      .map(id => factories[id])
      .filter(Boolean)
      .map(factory => ({
        id: factory.id,
        name: factory.name ?? null,
        location: factory.location ?? null,
        progress: factory.progress ?? null,
        inputs: factory.inputs,
        outputs: factory.outputs,
        url: factoryUrl(factory.id),
      }));
  },

  importFactory: params => {
    const { payload, navigate } = params;
    if (!isSerializedFactory(payload)) {
      throw new Error('payload is not a valid SerializedFactory');
    }
    selectedGame();
    const factoryId = v4();
    useStore
      .getState()
      .importSerializedFactoryIntoCurrentGame(factoryId, payload);
    const name =
      useStore.getState().factories.factories[factoryId]?.name ?? 'Factory';
    notifications.show({
      title: 'Factory added by Claude',
      message: name,
      color: 'teal',
    });
    if (navigate !== false) navigateTo(`/factories/${factoryId}/calculator`);
    return { factoryId, name, url: factoryUrl(factoryId) };
  },

  applySave: params => {
    const { save, recipes, usedNodes } = params;
    const candidate = save as Partial<ParsedSatisfactorySave> | undefined;
    if (
      !candidate ||
      !isStringArray(candidate.availableRecipes) ||
      !isStringArray(candidate.usedNodeIds) ||
      !isStringArray(candidate.collectedCollectibleIds) ||
      !Array.isArray(candidate.nodeOverrides) ||
      !Array.isArray(candidate.players)
    ) {
      throw new Error('save is not a valid parsed savegame summary');
    }
    const { gameId } = selectedGame();
    const parsed = candidate as ParsedSatisfactorySave;
    useStore.getState().updateGameFromSavegame(gameId, parsed, {
      defaultRecipes: recipes !== false,
      usedNodes: usedNodes === true,
    });
    useStore.getState().setPlayers(gameId, parsed.players);
    return {
      gameId,
      allowedRecipeCount:
        useStore.getState().games.games[gameId]?.allowedRecipes?.length ?? null,
    };
  },
};

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return 'Unexpected error';
}

if (import.meta.hot) {
  const hot = import.meta.hot;
  for (const event of ['focus', 'pointerdown', 'keydown'])
    window.addEventListener(event, markActive);
  hot.on(REQUEST_EVENT, (request: BridgeRequest) => {
    const handler = handlers[request.method];
    if (!handler) {
      hot.send(RESPONSE_EVENT, {
        id: request.id,
        ok: false,
        error: `Unknown method: ${request.method}`,
      });
      return;
    }
    try {
      const result = handler(request.params ?? {});
      hot.send(RESPONSE_EVENT, { id: request.id, ok: true, result });
    } catch (error) {
      logger.warn('MCP bridge request failed', request.method, error);
      hot.send(RESPONSE_EVENT, {
        id: request.id,
        ok: false,
        error: errorMessage(error),
      });
    }
  });
  logger.info('MCP bridge listening');
}
