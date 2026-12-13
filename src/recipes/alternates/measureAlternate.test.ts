import type { Highs } from 'highs';
import { beforeAll, describe, expect, test } from 'vitest';
import { AllFactoryRecipes, type FactoryRecipe } from '@/recipes/FactoryRecipe';
import { loadHighs } from '@/solver/algorithm/solveProduction';
import { measureAlternate } from './measureAlternate';

function recipeNamed(name: string): FactoryRecipe {
  const recipe = AllFactoryRecipes.find(r => r.name === name);
  if (!recipe) throw new Error(`No recipe named ${name}`);
  return recipe;
}

let highs: Highs;

beforeAll(async () => {
  highs = await loadHighs();
});

describe('measureAlternate', () => {
  test('a screw-heavy alternate moves more belt items than the default chain', () => {
    // Arrange
    const boltedPlate = recipeNamed('Alternate: Bolted Iron Plate');

    // Act
    const entry = measureAlternate(highs, boltedPlate, 60);

    // Assert
    expect(entry.alternate!.recipeIds).toContain(boltedPlate.id);
    expect(entry.alternate!.beltItemsPerMin).toBeGreaterThan(
      entry.baseline!.beltItemsPerMin,
    );
  });

  test('a screw-free alternate moves fewer belt items than the default chain', () => {
    // Act
    const entry = measureAlternate(
      highs,
      recipeNamed('Alternate: Stitched Iron Plate'),
      60,
    );

    // Assert
    expect(entry.alternate!.beltItemsPerMin).toBeLessThan(
      entry.baseline!.beltItemsPerMin,
    );
  });

  test('adds the alternate an ingredient depends on', () => {
    // Act
    const entry = measureAlternate(
      highs,
      recipeNamed('Alternate: Distilled Silica'),
      60,
    );

    // Assert
    expect(entry.requires).toEqual([
      recipeNamed('Alternate: Quartz Purification').id,
    ]);
    expect(entry.alternate).not.toBeNull();
  });

  test('adds a needed alternate even when a fuel recipe lists the ingredient as a byproduct', () => {
    // Arrange: Compacted Coal only comes from its alternate in practice;
    // Rocket Fuel makes it as a byproduct but needs it upstream.
    const fineBlackPowder = recipeNamed('Alternate: Fine Black Powder');

    // Act
    const entry = measureAlternate(highs, fineBlackPowder, 1);

    // Assert
    expect(entry.requires).toEqual([
      recipeNamed('Alternate: Compacted Coal').id,
    ]);
    expect(entry.alternate).not.toBeNull();
  });

  test('marks hand-gathered alternates as unplannable', () => {
    // Act
    const entry = measureAlternate(
      highs,
      recipeNamed('Alternate: Charcoal'),
      60,
    );

    // Assert
    expect(entry.alternate).toBeNull();
    expect(entry.reason).toMatch(/^needs hand-gathered /);
  });

  test('rejects a plan that makes the product without the alternate', () => {
    // Arrange: Heavy Oil Residue is also a byproduct of default refinery
    // recipes, so the solver may never run this alternate.
    const alternate = recipeNamed('Alternate: Heavy Oil Residue');

    // Act
    const entry = measureAlternate(highs, alternate, 60);

    // Assert
    if (entry.alternate) {
      expect(entry.alternate.recipeIds).toContain(alternate.id);
    } else {
      expect(entry.reason).toBe('made without this recipe');
    }
  });

  test('power follows exact building counts, not whole machines', () => {
    // Act: 1 Iron Ingot per minute needs a small fraction of one refinery.
    const entry = measureAlternate(
      highs,
      recipeNamed('Alternate: Pure Iron Ingot'),
      1,
    );

    // Assert
    expect(entry.alternate!.powerMW).toBeLessThan(5);
  });

  test('gives the default chain the alternate it cannot run without', () => {
    // Act: default Rocket Fuel needs Turbofuel, which needs Compacted Coal.
    const entry = measureAlternate(
      highs,
      recipeNamed('Alternate: Nitro Rocket Fuel'),
      1,
    );

    // Assert
    expect(entry.baseline).not.toBeNull();
    expect(entry.baselineRequires).toEqual([
      recipeNamed('Alternate: Compacted Coal').id,
    ]);
  });

  test('never lists the measured alternate as its own requirement', () => {
    // Arrange: Dark-Ion Fuel also makes Compacted Coal, which its chain needs.
    const darkIon = recipeNamed('Alternate: Dark-Ion Fuel');

    // Act
    const entry = measureAlternate(highs, darkIon, 1);

    // Assert
    expect(entry.requires).not.toContain(darkIon.id);
  });

  test('baseline is null when the pool cannot make the product', () => {
    // Act
    const entry = measureAlternate(
      highs,
      recipeNamed('Alternate: Automated Miner'),
      60,
    );

    // Assert
    expect(entry.baseline).toBeNull();
  });

  test('flags MAM research alternates', () => {
    // Act
    const entry = measureAlternate(
      highs,
      recipeNamed('Alternate: Compacted Coal'),
      60,
    );

    // Assert
    expect(entry.mam).toBe(true);
  });
});
