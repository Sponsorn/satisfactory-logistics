import type { GameSettings } from '@/games/Game';

export function saveUpdateOptions(settings: GameSettings | undefined) {
  return {
    map: settings?.updateMapFromSaves ?? true,
    recipes: settings?.updateRecipesFromSaves ?? false,
  };
}
