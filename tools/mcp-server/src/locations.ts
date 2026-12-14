import { categoryFor } from '@/map/infrastructure/infrastructureCategories';
import { AllFactoryBuildingsMap } from '@/recipes/FactoryBuilding';
import { AllFactoryRecipesMap } from '@/recipes/FactoryRecipe';
import { buildingName, itemName } from './gameData';

/** power is generators and batteries; power_network is poles, wall outlets and towers. */
export type MachineCategory =
  | 'production'
  | 'power'
  | 'power_network'
  | 'storage'
  | 'logistics'
  | 'transport'
  | 'foundation'
  | 'decor'
  | 'other';

const POWER_NETWORK_PATHS = ['/Buildable/Factory/PowerPole', '/Buildable/Factory/PowerLine', '/Buildable/Factory/PowerTower'];

const LIGHTWEIGHT_SUBSYSTEM_TYPEPATH = '/Script/FactoryGame.FGLightweightBuildableSubsystem';

function locationCategory(typePath: string): MachineCategory {
  const category = categoryFor(typePath);
  if (category === 'power' && POWER_NETWORK_PATHS.some(path => typePath.includes(path))) {
    return 'power_network';
  }
  return category;
}

/** Catalog name, else the class id made readable: Build_Foundation_8x4_01_C becomes "Foundation 8x4 01". */
function displayName(classId: string): string {
  if (AllFactoryBuildingsMap[classId]) return buildingName(classId);
  return classId
    .replace(/^Build_/, '')
    .replace(/_C$/, '')
    .replace(/_/g, ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2');
}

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
  if (!obj.typePath.includes('/Buildable/')) return null;
  const classId = obj.typePath.split('.').pop() ?? '';
  const category = locationCategory(obj.typePath);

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
    building: displayName(classId),
    category,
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

interface LightweightSubsystemLike {
  typePath?: unknown;
  specialProperties?: {
    buildables?: {
      typeReference?: { pathName?: unknown };
      instances?: { transform?: { translation?: { x?: unknown; y?: unknown; z?: unknown } } }[];
    }[];
  };
}

/** Since 1.0 foundations, walls and most decor live as instances inside one lightweight subsystem object. */
export function readLightweightLocations(raw: unknown): MachineLocation[] {
  const obj = raw as LightweightSubsystemLike;
  if (obj?.typePath !== LIGHTWEIGHT_SUBSYSTEM_TYPEPATH) return [];
  const locations: MachineLocation[] = [];
  for (const group of obj.specialProperties?.buildables ?? []) {
    const typePath = group.typeReference?.pathName;
    if (typeof typePath !== 'string') continue;
    const building = displayName(typePath.split('.').pop() ?? '');
    const category = locationCategory(typePath);
    for (const instance of group.instances ?? []) {
      const t = instance.transform?.translation;
      const x = finiteNumber(t?.x);
      const y = finiteNumber(t?.y);
      const z = finiteNumber(t?.z);
      if (x === undefined || y === undefined || z === undefined) continue;
      locations.push({ building, category, x: cmToM(x), y: cmToM(y), z: cmToM(z) });
    }
  }
  return locations;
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
