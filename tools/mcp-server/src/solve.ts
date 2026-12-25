import type { Highs } from 'highs';
import type { Factory, FactoryInput, FactoryOutput } from '@/factories/Factory';
// Type-only: the module itself imports the UI store.
import type { SerializedFactory } from '@/games/store/gameFactoriesActions';
import { AllFactoryRecipes } from '@/recipes/FactoryRecipe';
import { getAllDefaultRecipesIds } from '@/recipes/graph/getAllDefaultRecipes';
import {
  loadHighs,
  type SolverProductionRequest,
  solveProduction,
} from '@/solver/algorithm/solveProduction';
import { calculateMachineNodeBuildings } from '@/solver/layout/nodes/machine-node/postprocess/calculateMachineNodeBuildings';
import type { SolverInstance, SolverRequest } from '@/solver/store/Solver';
import { buildingName, resolveItem, resolveRecipe } from './gameData';

export type Objective = NonNullable<SolverRequest['objective']>;
export type InputConstraint = NonNullable<FactoryInput['constraint']>;

export interface PlanOutput {
  item: string;
  amount: number;
  maximize?: boolean;
}

export interface PlanInput {
  item: string;
  amount: number;
  constraint?: InputConstraint;
}

export interface PlanSpec {
  outputs: PlanOutput[];
  inputs?: PlanInput[];
  /** Recipe ids the solver may use. Built by the caller from a recipe source. */
  allowedRecipes: string[];
  includeRecipes?: string[];
  excludeRecipes?: string[];
  objective?: Objective;
  resourceLimits?: Array<{ item: string; max: number }>;
  blockedResources?: string[];
}

/** Must match SERIALIZED_FACTORY_SCHEMA_VERSION; the SerializedFactory type enforces it. */
const SERIALIZED_FACTORY_SCHEMA_VERSION = 1;

export type RecipeSource = 'save' | 'default' | 'all';

/** Mirrors gamesSlice.updateGameFromSavegame: unlocked recipes plus custom ones. */
export function recipesFromSave(availableRecipes: readonly string[]): string[] {
  const available = new Set(availableRecipes);
  return AllFactoryRecipes.filter(
    recipe => available.has(recipe.id) || recipe.customType != null,
  ).map(recipe => recipe.id);
}

export function recipesFor(source: Exclude<RecipeSource, 'save'>): string[] {
  return source === 'all'
    ? AllFactoryRecipes.map(recipe => recipe.id)
    : getAllDefaultRecipesIds();
}

let highsPromise: Promise<Highs> | null = null;
function getHighs(): Promise<Highs> {
  highsPromise ??= loadHighs();
  return highsPromise;
}

const round = (n: number, digits = 3): number =>
  Math.round(n * 10 ** digits) / 10 ** digits;

interface ResolvedPlan {
  request: SolverProductionRequest;
  outputs: FactoryOutput[];
  inputs: FactoryInput[];
  solverRequest: SolverRequest;
}

/** Turns names into ids and builds both the solver request and the stored request. */
export function resolvePlan(spec: Readonly<PlanSpec>): ResolvedPlan {
  const outputs: FactoryOutput[] = spec.outputs.map(o => ({
    resource: resolveItem(o.item).id,
    amount: o.amount,
    ...(o.maximize ? { objective: 'max' as const } : {}),
  }));
  const inputs: FactoryInput[] = (spec.inputs ?? []).map(i => ({
    resource: resolveItem(i.item).id,
    amount: i.amount,
    ...(i.constraint ? { constraint: i.constraint } : {}),
  }));

  const allowed = new Set(spec.allowedRecipes);
  for (const r of spec.includeRecipes ?? []) allowed.add(resolveRecipe(r).id);
  for (const r of spec.excludeRecipes ?? []) allowed.delete(resolveRecipe(r).id);

  const resourcesAmount = spec.resourceLimits?.length
    ? Object.fromEntries(
        spec.resourceLimits.map(l => [resolveItem(l.item).id, l.max]),
      )
    : undefined;
  const blockedResources = spec.blockedResources?.length
    ? spec.blockedResources.map(r => resolveItem(r).id)
    : undefined;

  const solverRequest: SolverRequest = {
    allowedRecipes: [...allowed],
    objective: spec.objective ?? 'minimize_resources',
    ...(resourcesAmount ? { resourcesAmount } : {}),
    ...(blockedResources ? { blockedResources } : {}),
  };
  return {
    request: { ...solverRequest, inputs, outputs },
    outputs,
    inputs,
    solverRequest,
  };
}

export interface MachineLine {
  recipe: string;
  recipeId: string;
  building: string;
  buildingsExact: number;
  buildingsRounded: number;
  product: string;
  productPerMin: number;
  powerMW: number;
}

export interface PlanSummary {
  status: string;
  feasible: boolean;
  machines: MachineLine[];
  rawResourcesPerMin: Record<string, number>;
  providedInputsPerMin: Record<string, number>;
  outputsPerMin: Record<string, number>;
  totalPowerMW: number;
  totalBuildings: number;
  allowedRecipeCount: number;
  notes: string[];
}

export async function solvePlan(spec: Readonly<PlanSpec>): Promise<{
  summary: PlanSummary;
  resolved: ResolvedPlan;
}> {
  const resolved = resolvePlan(spec);
  const highs = await getHighs();
  const solution = solveProduction(highs, resolved.request);
  const status = solution?.result.Status ?? 'Error';
  const summary: PlanSummary = {
    status,
    feasible: status === 'Optimal',
    machines: [],
    rawResourcesPerMin: {},
    providedInputsPerMin: {},
    outputsPerMin: {},
    totalPowerMW: 0,
    totalBuildings: 0,
    allowedRecipeCount: resolved.solverRequest.allowedRecipes?.length ?? 0,
    notes: [
      'Rates assume default game settings (no recipe or power multipliers) and 100% clock speed; the app may differ if the game has custom settings.',
    ],
  };
  if (!solution || !summary.feasible) {
    summary.notes.push(
      'No feasible plan. Try a different recipe source, include alternate recipes, relax input limits, or lower the target.',
    );
    return { summary, resolved };
  }

  for (const node of solution.nodes) {
    if (node.type === 'Machine') {
      const b = calculateMachineNodeBuildings(node.data, null);
      summary.machines.push({
        recipe: node.data.recipe.name,
        recipeId: node.data.recipe.id,
        building: buildingName(node.data.recipe.producedIn),
        buildingsExact: round(b.buildingsAmount),
        buildingsRounded: b.roundedBuildingsAmount,
        product: node.data.resource.name,
        productPerMin: round(node.data.value),
        powerMW: round(b.totalPower, 1),
      });
      summary.totalPowerMW += b.totalPower;
      summary.totalBuildings += b.roundedBuildingsAmount;
    } else if (node.type === 'Resource') {
      const target = node.data.isRaw
        ? summary.rawResourcesPerMin
        : summary.providedInputsPerMin;
      const name = node.data.resource.name;
      target[name] = round((target[name] ?? 0) + node.data.value);
    } else if (node.type === 'Byproduct') {
      const name = node.data.resource.name;
      summary.outputsPerMin[name] = round(
        (summary.outputsPerMin[name] ?? 0) + node.data.value,
      );
    }
  }
  summary.totalPowerMW = round(summary.totalPowerMW, 1);
  summary.machines.sort((a, b) => b.buildingsExact - a.buildingsExact);
  return { summary, resolved };
}

/** Builds the app's own single-factory backup format (see useImportFactory). */
export function toSerializedFactory(
  resolved: Readonly<ResolvedPlan>,
  name: string,
  description?: string,
  location?: string,
): SerializedFactory {
  // The importer assigns a fresh id; this one only has to be present.
  const placeholderId = 'imported-by-mcp';
  const factory: Factory = {
    id: placeholderId,
    name,
    description: description ?? null,
    location: location ?? null,
    inputs: resolved.inputs,
    outputs: resolved.outputs,
    progress: 'draft',
  };
  const solver: SolverInstance = {
    id: placeholderId,
    request: resolved.solverRequest,
  };
  return {
    schemaVersion: SERIALIZED_FACTORY_SCHEMA_VERSION,
    kind: 'factory',
    factory,
    solver,
    exportedAt: new Date().toISOString(),
  };
}

