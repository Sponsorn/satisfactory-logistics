import { describe, expect, it } from 'vitest';
import { saveUpdateOptions } from './saveUpdateOptions';

describe('saveUpdateOptions', () => {
  it('updates the map but not recipes when nothing has been set', () => {
    expect(saveUpdateOptions(undefined)).toEqual({
      map: true,
      recipes: false,
    });
  });

  it('follows the choices stored on the game', () => {
    const result = saveUpdateOptions({
      updateMapFromSaves: false,
      updateRecipesFromSaves: true,
    });

    expect(result).toEqual({ map: false, recipes: true });
  });
});
