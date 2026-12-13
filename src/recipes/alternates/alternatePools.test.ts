import { describe, expect, test } from 'vitest';
import { AllFactoryRecipes, type FactoryRecipe } from '@/recipes/FactoryRecipe';
import {
  findAlternatesMaking,
  findUnobtainableIngredients,
  getAlternatePoolRecipeIds,
  getBasePoolRecipeIds,
  isAlternateRecipe,
} from './alternatePools';

function recipeNamed(name: string): FactoryRecipe {
  const recipe = AllFactoryRecipes.find(r => r.name === name);
  if (!recipe) throw new Error(`No recipe named ${name}`);
  return recipe;
}

describe('getBasePoolRecipeIds', () => {
  test('base pool includes MAM recipes that are not alternates', () => {
    // Act
    const pool = getBasePoolRecipeIds();

    // Assert: Turbofuel is a MAM research recipe despite its id.
    expect(pool).toContain(recipeNamed('Turbofuel').id);
    const alternatesInPool = pool.filter(id =>
      isAlternateRecipe(AllFactoryRecipes.find(r => r.id === id)!),
    );
    expect(alternatesInPool).toEqual([]);
  });
});

describe('getAlternatePoolRecipeIds', () => {
  test("alternate pool swaps the product's pool recipes for the alternate", () => {
    // Arrange
    const castScrews = recipeNamed('Alternate: Cast Screws');

    // Act
    const pool = getAlternatePoolRecipeIds(castScrews);

    // Assert
    expect(pool).toContain(castScrews.id);
    expect(pool).not.toContain('Recipe_Screw_C');
  });
});

describe('findAlternatesMaking', () => {
  test('finds the alternates that make an item', () => {
    // Act
    const makers = findAlternatesMaking('Desc_DissolvedSilica_C');

    // Assert
    expect(makers).toEqual([recipeNamed('Alternate: Quartz Purification').id]);
  });
});

describe('findUnobtainableIngredients', () => {
  test('reports hand-gathered ingredients', () => {
    // Act
    const missing = findUnobtainableIngredients(
      recipeNamed('Alternate: Charcoal'),
    );

    // Assert
    expect(missing).toContain('Desc_Wood_C');
  });
});

describe('findUnobtainableIngredients through the chain', () => {
  test('reports ingredients only made from hand-gathered items', () => {
    // Act: Biomass has recipes, but they all start from Leaves, Wood or Mycelia.
    const missing = findUnobtainableIngredients(
      recipeNamed('Alternate: Biocoal'),
    );

    // Assert
    expect(missing).toContain('Desc_GenericBiomass_C');
  });
});
