import { categoryFor } from '@/map/infrastructure/infrastructureCategories';
import { AllFactoryBuildingsMap } from '@/recipes/FactoryBuilding';
import { AllFactoryRecipesMap } from '@/recipes/FactoryRecipe';
import { buildingName, itemName } from './gameData';

/** Categories worth locating; belts, pipes, poles and foundations are left out. */
export type MachineCategory = 'production' | 'power' | 'storage';

const MACHINE_CATEGORIES = new Set<string>(['production', 'power', 'storage']);

/** One placed machine. Coordinates are game world meters (the save stores cm). */
export interface MachineLocation {
  building: string;
  category: MachineCategory;
  recipe?: string;
  product?: string;
  clockPercent?: number;
  x: number;
  y: number;
  z: number;
}

export interface MachineArea {
  id: number;
  machineCount: number;
  center: { x: number; y: number; z: number };
  bounds: { minX: number; maxX: number; minY: number; maxY: number };
  buildings: Record<string, number>;
  recipes: { recipe: string; building: string; machines: number }[];
}

interface SaveObjectLike {
  typePath?: unknown;
  transform?: { translation?: { x?: unknown; y?: unknown; z?: unknown } };
  properties?: Record<string, { value?: unknown } | undefined>;
}

const round1 = (value: number): number => Math.round(value * 10) / 10;
const cmToM = (cm: number): number => round1(cm / 100);

function finiteNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

export function readMachineLocation(raw: unknown): MachineLocation | null {
  const obj = raw as SaveObjectLike;
  if (typeof obj?.typePath !== 'string') return null;
  const classId = obj.typePath.split('.').pop() ?? '';
  if (!AllFactoryBuildingsMap[classId]) return null;
  const category = categoryFor(obj.typePath);
  if (!MACHINE_CATEGORIES.has(category)) return null;

  const t = obj.transform?.translation;
  const x = finiteNumber(t?.x);
  const y = finiteNumber(t?.y);
  const z = finiteNumber(t?.z);
  if (x === undefined || y === undefined || z === undefined) return null;

  const recipeRef = obj.properties?.mCurrentRecipe?.value as
    | { pathName?: unknown }
    | undefined;
  const recipeId =
    typeof recipeRef?.pathName === 'string'
      ? recipeRef.pathName.split('.').pop()
      : undefined;
  const recipe = recipeId ? AllFactoryRecipesMap[recipeId] : undefined;
  const product = recipe?.products[0]?.resource;
  // mCurrentPotential is absent at the default 100% clock.
  const clock = finiteNumber(obj.properties?.mCurrentPotential?.value) ?? 1;

  return {
    building: buildingName(classId),
    category: category as MachineCategory,
    ...(recipe && {
      recipe: recipe.name,
      ...(product && { product: itemName(product) }),
      clockPercent: Math.round(clock * 100),
    }),
    x: cmToM(x),
    y: cmToM(y),
    z: cmToM(z),
  };
}

/**
 * Groups machines into areas: two machines share an area when a chain of
 * machines links them with each step at most `radiusM` apart horizontally.
 * Areas come back largest first, numbered from 1.
 */
export function clusterMachines(
  machines: readonly MachineLocation[],
  radiusM: number,
): MachineArea[] {
  const parent = machines.map((_, i) => i);
  const find = (i: number): number => {
    let root = i;
    while (parent[root] !== root) root = parent[root];
    while (parent[i] !== root) {
      const next = parent[i];
      parent[i] = root;
      i = next;
    }
    return root;
  };

  const radiusSq = radiusM * radiusM;
  for (let i = 0; i < machines.length; i++) {
    for (let j = i + 1; j < machines.length; j++) {
      const dx = machines[i].x - machines[j].x;
      const dy = machines[i].y - machines[j].y;
      if (dx * dx + dy * dy <= radiusSq) parent[find(i)] = find(j);
    }
  }

  const groups = new Map<number, MachineLocation[]>();
  machines.forEach((m, i) => {
    const root = find(i);
    const group = groups.get(root) ?? [];
    group.push(m);
    groups.set(root, group);
  });

  return [...groups.values()]
    .sort((a, b) => b.length - a.length)
    .map((group, index) => summarizeArea(index + 1, group));
}

function summarizeArea(id: number, group: MachineLocation[]): MachineArea {
  const buildings: Record<string, number> = {};
  const recipes = new Map<string, { recipe: string; building: string; machines: number }>();
  let sx = 0;
  let sy = 0;
  let sz = 0;
  const bounds = {
    minX: Number.POSITIVE_INFINITY,
    maxX: Number.NEGATIVE_INFINITY,
    minY: Number.POSITIVE_INFINITY,
    maxY: Number.NEGATIVE_INFINITY,
  };
  for (const m of group) {
    buildings[m.building] = (buildings[m.building] ?? 0) + 1;
    if (m.recipe) {
      const key = `${m.recipe}|${m.building}`;
      const entry = recipes.get(key) ?? { recipe: m.recipe, building: m.building, machines: 0 };
      entry.machines += 1;
      recipes.set(key, entry);
    }
    sx += m.x;
    sy += m.y;
    sz += m.z;
    bounds.minX = Math.min(bounds.minX, m.x);
    bounds.maxX = Math.max(bounds.maxX, m.x);
    bounds.minY = Math.min(bounds.minY, m.y);
    bounds.maxY = Math.max(bounds.maxY, m.y);
  }
  const n = group.length;
  return {
    id,
    machineCount: n,
    center: { x: round1(sx / n), y: round1(sy / n), z: round1(sz / n) },
    bounds,
    buildings,
    recipes: [...recipes.values()].sort(
      (a, b) => b.machines - a.machines || a.recipe.localeCompare(b.recipe),
    ),
  };
}
