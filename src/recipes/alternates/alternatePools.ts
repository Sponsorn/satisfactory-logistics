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

/** Alternates that make ingredients the base pool cannot provide. One level deep. */
export function findRequiredAlternates(alternate: FactoryRecipe): string[] {
  const pool = getBasePoolRecipeIds().map(id => recipesById.get(id)!);
  const required = new Set<string>();
  for (const { resource } of alternate.ingredients) {
    if (isWorldResource(resource)) continue;
    if (pool.some(r => makes(r, resource))) continue;
    for (const r of AllFactoryRecipes) {
      if (r.id !== alternate.id && isAlternateRecipe(r) && makes(r, resource)) {
        required.add(r.id);
      }
    }
  }
  return [...required];
}

/** Ingredients no recipe makes and no extractor provides, such as Wood. */
export function findUnobtainableIngredients(
  alternate: FactoryRecipe,
): string[] {
  return alternate.ingredients
    .map(i => i.resource)
    .filter(
      resource =>
        !isWorldResource(resource) &&
        !AllFactoryRecipes.some(r => makes(r, resource)),
    );
}
