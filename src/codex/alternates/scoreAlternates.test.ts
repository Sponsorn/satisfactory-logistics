import { describe, expect, test } from 'vitest';
import type {
  AlternateMetricsEntry,
  AlternateMetricsFile,
  PlanMetrics,
} from '@/recipes/alternates/AlternateMetrics';
import {
  metricContribution,
  rankAlternates,
  scoreAlternate,
} from './scoreAlternates';

function plan(overrides: Partial<PlanMetrics> = {}): PlanMetrics {
  return {
    resources: { Desc_OreIron_C: 30 },
    scarcityCost: 1,
    beltItemsPerMin: 100,
    pipeFluidPerMin: 0,
    powerMW: 40,
    machines: 4,
    recipeIds: ['Recipe_IngotIron_C', 'Recipe_IronPlate_C'],
    byproducts: {},
    ...overrides,
  };
}

function entry(
  overrides: Partial<AlternateMetricsEntry> = {},
): AlternateMetricsEntry {
  return {
    recipeId: 'Recipe_Alternate_ReinforcedIronPlate_2_C',
    productId: 'Desc_IronPlateReinforced_C',
    mam: false,
    requires: [],
    baseline: plan(),
    alternate: plan(),
    ...overrides,
  };
}

function file(entries: AlternateMetricsEntry[]): AlternateMetricsFile {
  return {
    version: 1,
    generatedAt: '2026-12-13T00:00:00Z',
    targetPerMin: 1,
    entries,
  };
}

describe('metricContribution', () => {
  test('half the cost scores one point', () => {
    expect(metricContribution(10, 5)).toBe(1);
  });

  test('treats zero in both plans as no change', () => {
    expect(metricContribution(0, 0)).toBe(0);
  });

  test('clamps a metric that appears only in the alternate', () => {
    expect(metricContribution(0, 7)).toBe(-2);
  });
});

describe('scoreAlternate', () => {
  test('an identical plan scores 50', () => {
    // Act
    const scored = scoreAlternate(entry());

    // Assert
    expect(scored.score).toBe(50);
  });

  test('belt-heavy alternate scores below 50 with belt load in the why text', () => {
    // Arrange
    const beltHeavy = entry({ alternate: plan({ beltItemsPerMin: 300 }) });

    // Act
    const scored = scoreAlternate(beltHeavy);

    // Assert
    expect(scored.score).toBeLessThan(50);
    expect(scored.why).toContain('belt load +200%');
  });

  test('notes new raw resources and byproducts', () => {
    // Arrange
    const withWater = entry({
      alternate: plan({
        resources: { Desc_OreIron_C: 30, Desc_Water_C: 20 },
        byproducts: { Desc_HeavyOilResidue_C: 5 },
      }),
    });

    // Act
    const scored = scoreAlternate(withWater);

    // Assert
    expect(scored.why).toContain('needs Water');
    expect(scored.why).toContain('makes Heavy Oil Residue');
  });

  test('reports a belt load the default chain does not have as new', () => {
    // Arrange
    const newBelt = entry({
      baseline: plan({ beltItemsPerMin: 0 }),
      alternate: plan({ beltItemsPerMin: 0.67 }),
    });

    // Act
    const scored = scoreAlternate(newBelt);

    // Assert
    expect(scored.why).toContain('belt load new');
    expect(scored.why).not.toContain('+300%');
  });

  test('reports the real change when a ratio is beyond the clamp', () => {
    // Arrange: 100x the power is clamped in the score, not in the text.
    const hungry = entry({ alternate: plan({ powerMW: 4000 }) });

    // Act
    const scored = scoreAlternate(hungry);

    // Assert
    expect(scored.why).toContain('power +9900%');
  });

  test('reports a metric that drops to zero as -100%', () => {
    // Arrange
    const noBelt = entry({ alternate: plan({ beltItemsPerMin: 0 }) });

    // Act
    const scored = scoreAlternate(noBelt);

    // Assert
    expect(scored.why).toContain('belt load -100%');
  });

  test('a tiny belt load where the default has none is a small penalty', () => {
    // Arrange: target rate is 1/min in the fixture file.
    const tiny = entry({
      baseline: plan({ beltItemsPerMin: 0 }),
      alternate: plan({ beltItemsPerMin: 0.67 }),
    });

    // Act
    const scored = scoreAlternate(tiny, 1);

    // Assert
    expect(scored.contributions.belt).toBeGreaterThan(-1);
  });

  test('stays finite when a fluid product moves no belt items in either plan', () => {
    // Arrange
    const fluidOnly = entry({
      baseline: plan({ beltItemsPerMin: 0 }),
      alternate: plan({ beltItemsPerMin: 0, powerMW: 20 }),
    });

    // Act
    const scored = scoreAlternate(fluidOnly);

    // Assert
    expect(Number.isFinite(scored.score)).toBe(true);
    expect(scored.contributions.belt).toBe(0);
  });
});

describe('rankAlternates', () => {
  test('skips entries for recipes no longer in the game data', () => {
    // Act
    const result = rankAlternates(file([entry({ recipeId: 'Recipe_Gone_C' })]));

    // Assert
    expect(result.ranked).toEqual([]);
    expect(result.noBaseline).toEqual([]);
    expect(result.unplanned).toEqual([]);
  });

  test('groups entries without a baseline or alternate plan', () => {
    // Arrange
    const noBaseline = entry({ baseline: null });
    const unplanned = entry({ alternate: null, reason: 'no feasible plan' });

    // Act
    const result = rankAlternates(file([noBaseline, unplanned]));

    // Assert
    expect(result.noBaseline).toEqual([noBaseline]);
    expect(result.unplanned).toEqual([unplanned]);
    expect(result.ranked).toEqual([]);
  });

  test('sorts ranked alternates best first', () => {
    // Arrange
    const worse = entry({ alternate: plan({ scarcityCost: 2 }) });
    const better = entry({
      recipeId: 'Recipe_Alternate_Screw_C',
      alternate: plan({ scarcityCost: 0.5 }),
    });

    // Act
    const result = rankAlternates(file([worse, better]));

    // Assert
    expect(result.ranked.map(r => r.entry.recipeId)).toEqual([
      'Recipe_Alternate_Screw_C',
      'Recipe_Alternate_ReinforcedIronPlate_2_C',
    ]);
  });
});
