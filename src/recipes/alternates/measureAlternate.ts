import type { Highs } from 'highs';
import { AllFactoryItemsMap, FactoryItemForm } from '@/recipes/FactoryItem';
import type { FactoryRecipe } from '@/recipes/FactoryRecipe';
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
      metrics.powerMW += buildings.totalPower;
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

/** Ingredients the base pool cannot actually produce, even if a recipe lists them. */
function findBlockingIngredients(
  highs: Highs,
  alternate: FactoryRecipe,
): string[] {
  return alternate.ingredients
    .map(i => i.resource)
    .filter(
      resource =>
        !isWorldResource(resource) &&
        !measurePlan(highs, getBasePoolRecipeIds(), resource, 1),
    );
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

  entry.baseline = measurePlan(
    highs,
    getBasePoolRecipeIds(),
    productId,
    targetPerMin,
  );

  let plan = measurePlan(
    highs,
    getAlternatePoolRecipeIds(alternate),
    productId,
    targetPerMin,
  );
  if (!plan) {
    const candidates = findBlockingIngredients(highs, alternate).flatMap(
      findAlternatesMaking,
    );
    if (candidates.length > 0) {
      plan = measurePlan(
        highs,
        getAlternatePoolRecipeIds(alternate, candidates),
        productId,
        targetPerMin,
      );
      entry.requires = plan
        ? candidates.filter(id => plan!.recipeIds.includes(id))
        : candidates;
    }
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
