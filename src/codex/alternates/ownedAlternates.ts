import { isAlternateRecipe } from '@/recipes/alternates/alternatePools';
import { AllFactoryItemsMap } from '@/recipes/FactoryItem';
import { AllFactoryRecipesMap } from '@/recipes/FactoryRecipe';
import type { ScoredAlternate } from './scoreAlternates';

/**
 * Alternates in the game's recipe list, or null when the list says nothing
 * about ownership: missing, or holding no alternates (migrations and imports
 * often set it to the default recipes only).
 */
export function ownedAlternateIds(
  allowedRecipes: readonly string[] | undefined,
): Set<string> | null {
  if (!allowedRecipes) return null;
  const owned = new Set(
    allowedRecipes.filter(id => {
      const recipe = AllFactoryRecipesMap[id];
      return recipe != null && isAlternateRecipe(recipe);
    }),
  );
  return owned.size > 0 ? owned : null;
}

export function filterRanked(
  ranked: readonly ScoredAlternate[],
  query: string,
  owned: Set<string> | null,
  ownedOnly: boolean,
): ScoredAlternate[] {
  const q = query.trim().toLowerCase();
  return ranked.filter(({ entry }) => {
    if (ownedOnly && owned && !owned.has(entry.recipeId)) return false;
    if (!q) return true;
    const recipeName = AllFactoryRecipesMap[entry.recipeId]?.name ?? '';
    const productName = AllFactoryItemsMap[entry.productId]?.name ?? '';
    return (
      recipeName.toLowerCase().includes(q) ||
      productName.toLowerCase().includes(q)
    );
  });
}
