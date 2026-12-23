import { AllFactoryBuildingsMap } from '@/recipes/FactoryBuilding';
import {
  AllFactoryRecipesMap,
  type FactoryRecipe,
  getRecipeProductPerBuilding,
} from '@/recipes/FactoryRecipe';
import {
  createInspectAccumulator,
  inspectObject,
} from '@/recipes/savegame/inspectSavegame';
import RawWorldResourceNodes from '@/recipes/WorldResourceNodes.json';
import type { Purity, WorldResourceNode } from '@/recipes/WorldResourceNodes';
import { buildingName, itemName } from './gameData';
import {
  type Properties,
  readBool,
  readNumber,
  readRefTail,
  roundTo,
  type SaveObjectLike,
  tail,
} from './saveObjects';

/** Below this share of the measurement window a machine counts as idle. */
const IDLE_UPTIME = 0.01;

export const PURITY_MULTIPLIER: Record<Purity, number> = { impure: 0.5, normal: 1, pure: 2 };

export type MachineState = 'running' | 'idle' | 'paused' | 'noHistory';
export type StateCounts = Record<MachineState, number>;

export type ResourceNode = Omit<WorldResourceNode, 'source'>;

export interface SaveContext {
  /** Map nodes by id, with the save's node randomization applied. */
  nodes: Map<string, ResourceNode>;
  /** Path names of all connections on a power circuit. Undefined when the save lists no circuits. */
  gridConnections?: Set<string>;
  gridCount: number;
}

export function createSaveContext(objects: readonly SaveObjectLike[]): SaveContext {
  const nodes = new Map((RawWorldResourceNodes as ResourceNode[]).map(n => [n.id, n]));
  const inspected = createInspectAccumulator();
  const gridConnections = new Set<string>();
  let gridCount = 0;
  for (const obj of objects) {
    inspectObject(inspected, obj);
    if (obj.typePath !== '/Script/FactoryGame.FGPowerCircuit') continue;
    gridCount += 1;
    const members = obj.properties?.mComponents?.values;
    for (const member of Array.isArray(members) ? members : []) {
      if (typeof member?.pathName === 'string') gridConnections.add(member.pathName);
    }
  }
  for (const { id, resource, purity } of inspected.nodeOverrides.values()) {
    const node = nodes.get(id);
    if (node) nodes.set(id, { ...node, resource, displayName: undefined, ...(purity && { purity }) });
  }
  return { nodes, gridCount, ...(gridCount > 0 && { gridConnections }) };
}

function windowUptime(properties: Properties, prefix: string): number | null {
  const duration = readNumber(properties[`${prefix}Duration`]) ?? 0;
  if (duration <= 0) return null;
  const produced = readNumber(properties[`${prefix}ProduceDuration`]) ?? 0;
  return Math.min(1, Math.max(0, produced / duration));
}

/** Share of time spent producing (0 to 1), or null without history. */
export function readUptime(properties: Properties): number | null {
  return (
    windowUptime(properties, 'mLastProductivityMeasurement') ??
    windowUptime(properties, 'mCurrentProductivityMeasurement')
  );
}

export function readState(properties: Properties): MachineState {
  if (readBool(properties.mIsProductionPaused)) return 'paused';
  const uptime = readUptime(properties);
  if (uptime === null) return 'noHistory';
  return uptime < IDLE_UPTIME ? 'idle' : 'running';
}

/** Share of time that counts towards output and load: zero for paused and unmeasured machines. */
export function effectiveUptime(machine: { state: MachineState; uptime: number | null }): number {
  return machine.state === 'paused' ? 0 : (machine.uptime ?? 0);
}

export interface MachineReading {
  classId: string;
  recipe?: FactoryRecipe;
  productId?: string;
  purity?: Purity;
  clock: number;
  /** Somersloop output multiplier, 1 without somersloops. */
  boost: number;
  state: MachineState;
  uptime: number | null;
  /** Null when the resource node is not in the map data. */
  nominalPerMin: number | null;
  /** Null when the rate or the uptime is unknown. */
  estimatedPerMin: number | null;
  onPowerGrid?: boolean;
}

function readRate(classId: string, properties: Properties, context: SaveContext) {
  const recipe = AllFactoryRecipesMap[readRefTail(properties.mCurrentRecipe) ?? ''];
  if (recipe) {
    const productId = recipe.products[0]?.resource;
    return {
      recipe,
      productId,
      perMin: productId ? getRecipeProductPerBuilding(recipe, productId) : 0,
    };
  }
  const extractor = AllFactoryBuildingsMap[classId]?.extractor;
  const nodeId = readRefTail(properties.mExtractableResource);
  if (!extractor?.itemsPerMinute || !nodeId) return null;
  const node = context.nodes.get(nodeId);
  if (node) {
    return {
      productId: node.resource,
      purity: node.purity,
      perMin: extractor.itemsPerMinute * PURITY_MULTIPLIER[node.purity],
    };
  }
  // Water volumes have no purity and are not in the node data.
  if (classId === 'Build_WaterPump_C') {
    return { productId: 'Desc_Water_C', perMin: extractor.itemsPerMinute };
  }
  return { perMin: null };
}

/** Reads a manufacturer with a recipe or a placed extractor. Null for anything else. */
export function readMachine(obj: SaveObjectLike, context: SaveContext): MachineReading | null {
  if (typeof obj.typePath !== 'string') return null;
  const classId = tail(obj.typePath);
  const properties = obj.properties ?? {};
  if (!AllFactoryBuildingsMap[classId]) return null;
  const rate = readRate(classId, properties, context);
  if (!rate) return null;

  // Both are absent at their default of 1.
  const clock = readNumber(properties.mCurrentPotential) ?? 1;
  const boost = readNumber(properties.mCurrentProductionBoost) ?? 1;
  const uptime = readUptime(properties);
  const state = readState(properties);
  const { perMin, ...source } = rate;
  const nominalPerMin = perMin === null ? null : perMin * clock * boost;
  const known = state === 'paused' || uptime !== null;
  return {
    classId,
    ...source,
    clock,
    boost,
    state,
    uptime,
    nominalPerMin,
    estimatedPerMin:
      nominalPerMin === null || !known ? null : nominalPerMin * effectiveUptime({ state, uptime }),
    ...(context.gridConnections && {
      onPowerGrid: (obj.components ?? []).some(c =>
        context.gridConnections?.has(String(c.pathName)),
      ),
    }),
  };
}

export function countStates(machines: readonly { state: MachineState }[]): StateCounts {
  const counts: StateCounts = { running: 0, idle: 0, paused: 0, noHistory: 0 };
  for (const { state } of machines) counts[state] += 1;
  return counts;
}

interface LineStats {
  machines: number;
  states: StateCounts;
  /** Machines with no power connection. Omitted when there are none. */
  notOnPowerGrid?: number;
  averageClockPercent: number;
  /** Weighted by clock and somersloop boost over measured, unpaused machines. */
  uptimePercent: number | null;
  /** Output if every machine ran nonstop at its clock and boost. */
  nominalOutputPerMin: number;
  /** Nominal output times measured uptime. Paused and unmeasured machines count as zero. */
  estimatedOutputPerMin: number;
}

export interface ProductionLine extends LineStats {
  recipe: string;
  recipeId: string;
  building: string;
  product: string;
}

export interface ExtractionLine extends LineStats {
  resource: string;
  building: string;
  /** Extractors left out of the rates because their node is not in the map data. */
  unknownRateMachines?: number;
}

function lineStats(machines: readonly MachineReading[]): LineStats {
  const sum = (value: (m: MachineReading) => number) =>
    machines.reduce((total, m) => total + value(m), 0);
  // Extractors on a line differ in purity, so weigh by rate where it is known.
  const weight = (m: MachineReading) =>
    m.uptime === null || m.state === 'paused' ? 0 : (m.nominalPerMin ?? m.clock * m.boost);
  const totalWeight = sum(weight);
  const offGrid = machines.filter(m => m.onPowerGrid === false).length;
  return {
    machines: machines.length,
    states: countStates(machines),
    ...(offGrid > 0 && { notOnPowerGrid: offGrid }),
    averageClockPercent: Math.round((sum(m => m.clock) / machines.length) * 100),
    uptimePercent:
      totalWeight > 0
        ? roundTo((sum(m => weight(m) * (m.uptime ?? 0)) / totalWeight) * 100, 1)
        : null,
    nominalOutputPerMin: roundTo(sum(m => m.nominalPerMin ?? 0), 2),
    estimatedOutputPerMin: roundTo(sum(m => m.estimatedPerMin ?? 0), 2),
  };
}

export function groupBy<T>(items: readonly T[], keyOf: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const group = groups.get(keyOf(item));
    if (group) group.push(item);
    else groups.set(keyOf(item), [item]);
  }
  return groups;
}

export function summarizeProduction(machines: readonly MachineReading[]): {
  production: ProductionLine[];
  extraction: ExtractionLine[];
} {
  const production: ProductionLine[] = [];
  for (const group of groupBy(machines.filter(m => m.recipe), m => m.recipe?.id ?? '').values()) {
    const { recipe, productId } = group[0];
    if (!recipe) continue;
    production.push({
      recipe: recipe.name,
      recipeId: recipe.id,
      building: buildingName(recipe.producedIn),
      product: itemName(productId ?? ''),
      ...lineStats(group),
    });
  }
  const extractors = machines.filter(m => !m.recipe);
  const extraction = [...groupBy(extractors, m => `${m.classId}|${m.productId}`).values()].map(
    (group): ExtractionLine => {
      const unknown = group.filter(m => m.nominalPerMin === null).length;
      return {
        resource: group[0].productId ? itemName(group[0].productId) : 'unknown',
        building: buildingName(group[0].classId),
        ...lineStats(group),
        ...(unknown > 0 && { unknownRateMachines: unknown }),
      };
    },
  );
  production.sort((a, b) => a.product.localeCompare(b.product));
  extraction.sort(
    (a, b) => a.resource.localeCompare(b.resource) || a.building.localeCompare(b.building),
  );
  return { production, extraction };
}
