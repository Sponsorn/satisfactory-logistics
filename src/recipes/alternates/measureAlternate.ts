import type { Highs } from 'highs';
import { AllFactoryBuildingsMap } from '@/recipes/FactoryBuilding';
import { AllFactoryItemsMap, FactoryItemForm } from '@/recipes/FactoryItem';
import {
  AllFactoryRecipesMap,
  type FactoryRecipe,
} from '@/recipes/FactoryRecipe';
import { isMAMRecipe } from '@/recipes/graph/SchematicGraph';
import { getWorldResourceMax, isWorldResource } from '@/recipes/WorldResources';
import { solveProduction } from '@/solver/algorithm/solveProduction';
import { calculateMachineNodeBuildings } from '@/solver/layout/nodes/machine-node/postprocess/calculateMachineNodeBuildings';
import type { AlternateMetricsEntry, PlanMetrics } from './AlternateMetrics';
import {
  findAlternatesMaking,
  findUnobtainableIngredients,
  getAlternatePoolRecipeIds,
  getBasePoolRecipeIds,
} from './alternatePools';

function addTo(map: Record<string, number>, key: string, amount: number) {
  map[key] = (map[key] ?? 0) + amount;
}

/** Solves `targetPerMin` of the product with these recipes; null when infeasible. */
export function measurePlan(
  highs: Highs,
  allowedRecipes: string[],
  productId: string,
  targetPerMin: number,
): PlanMetrics | null {
  const solution = solveProduction(highs, {
    allowedRecipes,
    objective: 'minimize_resources',
    inputs: [],
    outputs: [{ resource: productId, amount: targetPerMin }],
  });
  if (!solution || solution.result.Status !== 'Optimal') return null;

  const metrics: PlanMetrics = {
    resources: {},
    scarcityCost: 0,
    beltItemsPerMin: 0,
    pipeFluidPerMin: 0,
    powerMW: 0,
    machines: 0,
    recipeIds: [],
    byproducts: {},
  };
  const recipeIds = new Set<string>();

  for (const node of solution.nodes) {
    if (node.type === 'Machine') {
      const { recipe } = node.data;
      const buildings = calculateMachineNodeBuildings(node.data, null);
      metrics.machines += buildings.buildingsAmount;
      // Exact building count times average draw, as the solver's energy
      // constraint uses; totalPower rounds machines up to whole buildings.
      metrics.powerMW +=
        buildings.buildingsAmount *
        (AllFactoryBuildingsMap[recipe.producedIn]?.averagePowerConsumption ??
          0);
      recipeIds.add(recipe.id);
      for (const ingredient of recipe.ingredients) {
        const perMin =
          ((ingredient.amount * 60) / recipe.time) * buildings.buildingsAmount;
        if (
          AllFactoryItemsMap[ingredient.resource]?.form ===
          FactoryItemForm.Solid
        ) {
          metrics.beltItemsPerMin += perMin;
        } else {
          metrics.pipeFluidPerMin += perMin;
        }
      }
    } else if (node.type === 'Resource' && node.data.isRaw) {
      const id = node.data.resource.id;
      addTo(metrics.resources, id, node.data.value);
      const max = getWorldResourceMax(id, 'weight');
      if (max > 0) metrics.scarcityCost += node.data.value / max;
    } else if (node.type === 'Byproduct') {
      addTo(metrics.byproducts, node.data.resource.id, node.data.value);
    }
  }
  metrics.recipeIds = [...recipeIds];
  return metrics;
}

/**
 * Alternates that could unblock items the base pool cannot actually produce,
 * found by walking down through pool recipes that exist but cannot run.
 */
function findMissingAlternates(
  highs: Highs,
  itemIds: readonly string[],
  seen = new Set<string>(),
): string[] {
  const pool = getBasePoolRecipeIds();
  const found = new Set<string>();
  for (const item of itemIds) {
    if (seen.has(item) || isWorldResource(item)) continue;
    seen.add(item);
    if (measurePlan(highs, pool, item, 1)) continue;
    // Only recipes with the item as main product count: Rocket Fuel lists
    // Compacted Coal as a byproduct but needs it upstream.
    const poolRecipes = pool
      .map(id => AllFactoryRecipesMap[id])
      .filter(r => r?.products[0]?.resource === item);
    if (poolRecipes.length === 0) {
      for (const id of findAlternatesMaking(item)) found.add(id);
    }
    for (const recipe of poolRecipes) {
      const ingredients = recipe.ingredients.map(i => i.resource);
      for (const id of findMissingAlternates(highs, ingredients, seen)) {
        found.add(id);
      }
    }
  }
  return [...found];
}

/** Retries a failed plan with the missing alternates, keeping only those it used. */
function solveWithMissingAlternates(
  highs: Highs,
  pool: (extra: string[]) => string[],
  startItems: readonly string[],
  productId: string,
  targetPerMin: number,
): { plan: PlanMetrics | null; requires: string[] } {
  // Helpers must not make the product itself, or they would replace the
  // chain being measured (and the measured alternate would list itself).
  const candidates = findMissingAlternates(highs, startItems).filter(
    id =>
      !AllFactoryRecipesMap[id]?.products.some(p => p.resource === productId),
  );
  if (candidates.length === 0) return { plan: null, requires: [] };
  const plan = measurePlan(highs, pool(candidates), productId, targetPerMin);
  return {
    plan,
    requires: plan
      ? candidates.filter(id => plan.recipeIds.includes(id))
      : candidates,
  };
}

export function measureAlternate(
  highs: Highs,
  alternate: FactoryRecipe,
  targetPerMin: number,
): AlternateMetricsEntry {
  const productId = alternate.products[0].resource;
  const entry: AlternateMetricsEntry = {
    recipeId: alternate.id,
    productId,
    mam: isMAMRecipe(alternate.id),
    requires: [],
    baseline: null,
    alternate: null,
  };

  const unobtainable = findUnobtainableIngredients(alternate);
  if (unobtainable.length > 0) {
    const names = unobtainable.map(id => AllFactoryItemsMap[id]?.name ?? id);
    entry.reason = `needs hand-gathered ${names.join(', ')}`;
    return entry;
  }

  const basePool = getBasePoolRecipeIds();
  entry.baseline = measurePlan(highs, basePool, productId, targetPerMin);
  if (!entry.baseline) {
    const retry = solveWithMissingAlternates(
      highs,
      extra => [...basePool, ...extra],
      [productId],
      productId,
      targetPerMin,
    );
    entry.baseline = retry.plan;
    if (retry.plan && retry.requires.length > 0) {
      entry.baselineRequires = retry.requires;
    }
  }

  let plan = measurePlan(
    highs,
    getAlternatePoolRecipeIds(alternate),
    productId,
    targetPerMin,
  );
  if (!plan) {
    const retry = solveWithMissingAlternates(
      highs,
      extra => getAlternatePoolRecipeIds(alternate, extra),
      alternate.ingredients.map(i => i.resource),
      productId,
      targetPerMin,
    );
    plan = retry.plan;
    entry.requires = retry.requires;
  }

  if (!plan) {
    entry.reason = 'no feasible plan';
  } else if (!plan.recipeIds.includes(alternate.id)) {
    entry.reason = 'made without this recipe';
  } else {
    entry.alternate = plan;
  }
  return entry;
}
