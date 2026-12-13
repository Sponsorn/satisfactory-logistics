import { describe, expect, test } from 'vitest';
import type {
  AlternateMetricsEntry,
  PlanMetrics,
} from '@/recipes/alternates/AlternateMetrics';
import { filterRanked, ownedAlternateIds } from './ownedAlternates';
import { scoreAlternate } from './scoreAlternates';

const plan: PlanMetrics = {
  resources: { Desc_OreIron_C: 1 },
  scarcityCost: 1,
  beltItemsPerMin: 1,
  pipeFluidPerMin: 0,
  powerMW: 1,
  machines: 1,
  recipeIds: ['Recipe_IngotIron_C'],
  byproducts: {},
};

function scored(recipeId: string, productId: string) {
  const entry: AlternateMetricsEntry = {
    recipeId,
    productId,
    mam: false,
    requires: [],
    baseline: plan,
    alternate: plan,
  };
  return scoreAlternate(entry);
}

const ranked = [
  scored('Recipe_Alternate_Screw_C', 'Desc_IronScrew_C'),
  scored(
    'Recipe_Alternate_ReinforcedIronPlate_2_C',
    'Desc_IronPlateReinforced_C',
  ),
];

describe('ownedAlternateIds', () => {
  test('returns null when the game has no recipe list', () => {
    expect(ownedAlternateIds(undefined)).toBeNull();
  });

  test('returns null when the list holds only default recipes', () => {
    expect(
      ownedAlternateIds(['Recipe_IngotIron_C', 'Recipe_IronPlate_C']),
    ).toBeNull();
  });

  test('returns the owned alternates', () => {
    // Act
    const owned = ownedAlternateIds([
      'Recipe_Alternate_Screw_C',
      'Recipe_IngotIron_C',
    ]);

    // Assert
    expect(owned).toEqual(new Set(['Recipe_Alternate_Screw_C']));
  });
});

describe('filterRanked', () => {
  test('filter returns nothing for an unmatched query', () => {
    expect(filterRanked(ranked, 'zzzz', null, false)).toEqual([]);
  });

  test('matches the product name as well as the recipe name', () => {
    // Act
    const result = filterRanked(ranked, 'screw', null, false);

    // Assert
    expect(result.map(r => r.entry.recipeId)).toEqual([
      'Recipe_Alternate_Screw_C',
    ]);
  });

  test('owned-only filter keeps only owned rows', () => {
    // Act
    const result = filterRanked(
      ranked,
      '',
      new Set(['Recipe_Alternate_Screw_C']),
      true,
    );

    // Assert
    expect(result).toHaveLength(1);
  });
});
