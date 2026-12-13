import { AllFactoryBuildingsMap } from '@/recipes/FactoryBuilding';
import {
  AllFactoryItems,
  AllFactoryItemsMap,
  type FactoryItem,
} from '@/recipes/FactoryItem';
import {
  AllFactoryRecipes,
  AllFactoryRecipesMap,
  type FactoryRecipe,
} from '@/recipes/FactoryRecipe';

function normalize(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function suggestions<T extends { id: string; name: string }>(
  query: string,
  all: readonly T[],
): string {
  const q = normalize(query);
  const close = all
    .filter(x => normalize(x.name).includes(q) || q.includes(normalize(x.name)))
    .slice(0, 8)
    .map(x => `${x.name} (${x.id})`);
  return close.length > 0 ? ` Did you mean: ${close.join(', ')}?` : '';
}

/** Accepts an item id (`Desc_IronPlate_C`) or its in-game name. */
export function resolveItem(nameOrId: string): FactoryItem {
  const byId = AllFactoryItemsMap[nameOrId];
  if (byId) return byId;
  const q = normalize(nameOrId);
  const match = AllFactoryItems.find(
    item => normalize(item.name) === q || normalize(item.displayName) === q,
  );
  if (match) return match;
  throw new Error(
    `Unknown item "${nameOrId}".${suggestions(nameOrId, AllFactoryItems)}`,
  );
}

/**
 * Accepts a recipe id (`Recipe_Alternate_PureIronIngot_C`) or its name,
 * with or without the "Alternate: " prefix.
 */
export function resolveRecipe(nameOrId: string): FactoryRecipe {
  const byId = AllFactoryRecipesMap[nameOrId];
  if (byId) return byId;
  const q = normalize(nameOrId.replace(/^alternate:\s*/i, ''));
  const match = AllFactoryRecipes.find(
    recipe => normalize(recipe.name.replace(/^Alternate:\s*/, '')) === q,
  );
  if (match) return match;
  throw new Error(
    `Unknown recipe "${nameOrId}".${suggestions(nameOrId, AllFactoryRecipes)}`,
  );
}

export function itemName(id: string): string {
  return AllFactoryItemsMap[id]?.name ?? id;
}

export function buildingName(id: string): string {
  return AllFactoryBuildingsMap[id]?.name ?? id;
}

export interface RecipeSummary {
  id: string;
  name: string;
  building: string;
  alternate: boolean;
  ingredientsPerMin: Record<string, number>;
  productsPerMin: Record<string, number>;
}

function perMinute(amount: number, recipe: FactoryRecipe): number {
  return Math.round(((amount * 60) / recipe.time) * 1000) / 1000;
}

export function describeRecipe(recipe: FactoryRecipe): RecipeSummary {
  return {
    id: recipe.id,
    name: recipe.name,
    building: buildingName(recipe.producedIn),
    alternate: recipe.name.startsWith('Alternate'),
    ingredientsPerMin: Object.fromEntries(
      recipe.ingredients.map(i => [
        itemName(i.resource),
        perMinute(i.amount, recipe),
      ]),
    ),
    productsPerMin: Object.fromEntries(
      recipe.products.map(p => [
        itemName(p.resource),
        perMinute(p.amount, recipe),
      ]),
    ),
  };
}

export interface SearchResult {
  items: Array<{ id: string; name: string; form: string }>;
  recipes: RecipeSummary[];
}

/**
 * Case-insensitive search. Recipes match on their own name or on the name
 * of any product, so "iron plate" also finds Coated Iron Plate.
 */
export function searchGameData(
  query: string,
  kind: 'item' | 'recipe' | 'both',
  limit = 25,
): SearchResult {
  const q = normalize(query);
  const items =
    kind === 'recipe'
      ? []
      : AllFactoryItems.filter(item => normalize(item.name).includes(q))
          .slice(0, limit)
          .map(item => ({ id: item.id, name: item.name, form: item.form }));
  const recipes =
    kind === 'item'
      ? []
      : AllFactoryRecipes.filter(
          recipe =>
            normalize(recipe.name).includes(q) ||
            recipe.products.some(p => normalize(itemName(p.resource)).includes(q)),
        )
          .slice(0, limit)
          .map(describeRecipe);
  return { items, recipes };
}
