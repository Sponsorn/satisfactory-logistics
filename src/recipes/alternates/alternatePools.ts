import { AllFactoryRecipes, type FactoryRecipe } from '@/recipes/FactoryRecipe';
import {
  getAllDefaultRecipesIds,
  getAllMAMRecipeIds,
} from '@/recipes/graph/getAllDefaultRecipes';
import { isWorldResource } from '@/recipes/WorldResources';

export function isAlternateRecipe(recipe: FactoryRecipe): boolean {
  return recipe.name.startsWith('Alternate');
}

const recipesById = new Map(AllFactoryRecipes.map(r => [r.id, r]));

let basePool: string[] | null = null;

/** Default recipes plus MAM research recipes that are not alternates. */
export function getBasePoolRecipeIds(): string[] {
  basePool ??= [
    ...new Set([
      ...getAllDefaultRecipesIds(),
      ...getAllMAMRecipeIds().filter(
        id => !isAlternateRecipe(recipesById.get(id)!),
      ),
    ]),
  ];
  return basePool;
}

function makes(recipe: FactoryRecipe, itemId: string): boolean {
  return recipe.products.some(p => p.resource === itemId);
}

/**
 * The base pool with every recipe for the alternate's main product removed,
 * so the solver has to use the alternate.
 */
export function getAlternatePoolRecipeIds(
  alternate: FactoryRecipe,
  extra: readonly string[] = [],
): string[] {
  const product = alternate.products[0].resource;
  const pool = getBasePoolRecipeIds().filter(
    id => !makes(recipesById.get(id)!, product),
  );
  return [...new Set([...pool, alternate.id, ...extra])];
}

export function findAlternatesMaking(itemId: string): string[] {
  return AllFactoryRecipes.filter(
    r => isAlternateRecipe(r) && makes(r, itemId),
  ).map(r => r.id);
}

let obtainable: Set<string> | null = null;

/** Items reachable from world resources through any chain of recipes. */
function getObtainableItems(): Set<string> {
  if (obtainable) return obtainable;
  const items = new Set<string>();
  let changed = true;
  while (changed) {
    changed = false;
    for (const recipe of AllFactoryRecipes) {
      const ready = recipe.ingredients.every(
        i => isWorldResource(i.resource) || items.has(i.resource),
      );
      if (!ready) continue;
      for (const p of recipe.products) {
        if (!items.has(p.resource)) {
          items.add(p.resource);
          changed = true;
        }
      }
    }
  }
  obtainable = items;
  return items;
}

/** Ingredients no chain of recipes can make from world resources, such as Wood or Biomass. */
export function findUnobtainableIngredients(
  alternate: FactoryRecipe,
): string[] {
  const items = getObtainableItems();
  return alternate.ingredients
    .map(i => i.resource)
    .filter(resource => !isWorldResource(resource) && !items.has(resource));
}
