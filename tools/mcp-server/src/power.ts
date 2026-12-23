import { AllFactoryBuildingsMap, type FactoryBuilding } from '@/recipes/FactoryBuilding';
import { AllFactoryRecipes } from '@/recipes/FactoryRecipe';
import { displayName } from './locations';
import {
  countStates,
  effectiveUptime,
  groupBy,
  type MachineReading,
  PURITY_MULTIPLIER,
  readMachine,
  readState,
  readUptime,
  type SaveContext,
  type StateCounts,
} from './machineStats';
import {
  type Properties,
  readNumber,
  readRef,
  readRefTail,
  roundTo,
  type SaveObjectLike,
  tail,
} from './saveObjects';

const AUGMENTER_CLASS = 'Build_AlienPowerBuilding_C';
const MATRIX_ITEM = 'Desc_AlienPowerFuel_C';
// From mBasePowerProduction, mBaseBoostPercentage and the matrix's mBoostPercentage in docs-en.json.
const AUGMENTER_BASE_MW = 500;
const AUGMENTER_BOOST = 0.1;
const MATRIX_BOOST = 0.2;

/** The game records this draw for idle consumers, modded ones included. */
const STANDBY_MW = 0.1;

const GENERATOR_NAME = /Generator|Turbine|Reactor|SolarPanel/i;

const RECIPE_BUILDINGS = new Set(AllFactoryRecipes.map(r => r.producedIn));

export interface GeneratorGroup {
  building: string;
  modded: boolean;
  machines: number;
  states?: StateCounts;
  capacityMW: number;
  /** Capacity weighted by uptime. */
  averageCapacityMW: number;
  basis: string;
}

export interface UndeterminedGenerator {
  building: string;
  typePath: string;
  machines: number;
  reason: string;
}

export interface PowerSummary {
  generation: {
    generators: GeneratorGroup[];
    undetermined: UndeterminedGenerator[];
    augmenters: { count: number; fueled: number; baseMW: number; boostPercent: number };
    totalCapacityMW: number;
    totalAverageCapacityMW: number;
  };
  consumption: {
    machines: { machines: number; states: StateCounts; nameplateMW: number; averageLoadMW: number };
    other: { buildings: number; nameplateMW: number; drawAtSaveMW: number };
    withoutRecipe: Record<string, number>;
    byBuilding: Record<string, { count: number; nameplateMW: number; averageLoadMW: number }>;
    /** Buildings that draw power but have no known rating, at their draw when the game saved. */
    unknownRating: Record<string, { count: number; drawAtSaveMW: number }>;
    totalNameplateMW: number;
    totalAverageLoadMW: number;
  };
  headroom: { ifEverythingRunsMW: number; atAverageLoadMW: number };
  powerGrids: number;
  assumptions: string[];
}

interface GeneratorReading {
  building: string;
  typePath: string;
  modded: boolean;
  capacityMW: number | null;
  averageMW: number;
  state?: MachineReading['state'];
  basis: string;
}

function readGenerator(
  obj: SaveObjectLike,
  typePath: string,
  info: Properties,
  context: SaveContext,
): GeneratorReading | null {
  const classId = tail(typePath);
  if (!classId.startsWith('Build_')) return null;
  const properties = obj.properties ?? {};
  const known = AllFactoryBuildingsMap[classId]?.powerGenerator;
  const stored = readNumber(info.mBaseProduction) ?? readNumber(properties.mTurbinePowerProduction);
  const dynamic = readNumber(info.mDynamicProductionCapacity);
  const isGenerator =
    known ||
    stored !== undefined ||
    dynamic !== undefined ||
    (!AllFactoryBuildingsMap[classId] && GENERATOR_NAME.test(classId));
  if (!isGenerator) return null;

  const common = {
    building: displayName(classId),
    typePath,
    modded: !typePath.startsWith('/Game/FactoryGame/'),
  };
  if (classId === 'Build_GeneratorGeoThermal_C' && known) {
    const node = context.nodes.get(readRefTail(properties.mExtractableResource) ?? '');
    const capacityMW = node ? known.powerProduction * PURITY_MULTIPLIER[node.purity] : null;
    return { ...common, capacityMW, averageMW: capacityMW ?? 0, basis: 'average over the geyser cycle, by purity' };
  }
  if (!known && stored !== undefined) {
    return { ...common, capacityMW: stored, averageMW: stored, basis: 'output stored in the save' };
  }
  const capacityMW = known
    ? known.powerProduction * (readNumber(properties.mCurrentPotential) ?? 1)
    : (dynamic ?? null);
  const state = readState(properties);
  return {
    ...common,
    capacityMW,
    state,
    averageMW: (capacityMW ?? 0) * effectiveUptime({ state, uptime: readUptime(properties) }),
    basis: known ? 'rated output x clock' : 'capacity stored in the save',
  };
}

function holdsMatrix(properties: Properties, byName: Map<string, SaveObjectLike>): boolean {
  if ((readNumber(properties.mCurrentFuelBoostPercentage) ?? 0) > 0) return true;
  const stacks = byName.get(readRef(properties.mFuelInventory) ?? '')?.properties?.mInventoryStacks
    ?.values;
  return (Array.isArray(stacks) ? stacks : []).some(stack => {
    const item = stack?.properties?.Item?.value?.itemReference?.pathName;
    return (
      typeof item === 'string' &&
      tail(item) === MATRIX_ITEM &&
      (readNumber(stack.properties.NumItems) ?? 0) > 0
    );
  });
}

function machinePowerMW(machine: MachineReading, building: FactoryBuilding): number {
  const { recipe, clock, boost } = machine;
  // Variable-power recipes swing between constant and constant + factor.
  const base =
    recipe && recipe.powerConsumptionFactor > 1
      ? recipe.powerConsumption + recipe.powerConsumptionFactor / 2
      : building.averagePowerConsumption;
  return (
    base *
    clock ** building.powerConsumptionExponent *
    boost ** building.somersloopPowerConsumptionExponent
  );
}

const total = <T>(items: readonly T[], value: (item: T) => number): number =>
  items.reduce((sum, item) => sum + value(item), 0);

export function summarizePower(
  objects: readonly SaveObjectLike[],
  context: SaveContext,
): PowerSummary {
  const byName = new Map(objects.map(o => [String(o.instanceName), o]));
  const generators: GeneratorReading[] = [];
  const machines: { reading: MachineReading; nameplateMW: number; averageMW: number }[] = [];
  const others: { building: string; nameplateMW: number; averageMW: number }[] = [];
  const unknown: { building: string; drawMW: number }[] = [];
  const withoutRecipe: Record<string, number> = {};
  let augmenters = 0;
  let fueled = 0;

  for (const obj of objects) {
    if (typeof obj.typePath !== 'string') continue;
    const classId = tail(obj.typePath);
    const properties = obj.properties ?? {};
    const info = byName.get(readRef(properties.mPowerInfo) ?? '')?.properties ?? {};
    if (classId === AUGMENTER_CLASS) {
      augmenters += 1;
      if (holdsMatrix(properties, byName)) fueled += 1;
      continue;
    }
    const generator = readGenerator(obj, obj.typePath, info, context);
    if (generator) {
      generators.push(generator);
      continue;
    }
    const building = AllFactoryBuildingsMap[classId];
    const reading = readMachine(obj, context);
    if (building && reading) {
      const nameplateMW = machinePowerMW(reading, building);
      machines.push({ reading, nameplateMW, averageMW: nameplateMW * effectiveUptime(reading) });
      continue;
    }
    if (RECIPE_BUILDINGS.has(classId)) {
      const name = displayName(classId);
      withoutRecipe[name] = (withoutRecipe[name] ?? 0) + 1;
      continue;
    }
    const drawMW = readNumber(info.mTargetConsumption) ?? 0;
    if (building && building.averagePowerConsumption > 0) {
      const clock = readNumber(properties.mCurrentPotential) ?? 1;
      others.push({
        building: building.name,
        nameplateMW: building.averagePowerConsumption * clock ** building.powerConsumptionExponent,
        averageMW: drawMW,
      });
    } else if (drawMW > STANDBY_MW + 0.001) {
      unknown.push({ building: displayName(classId), drawMW });
    }
  }

  const determined = generators.filter(g => g.capacityMW !== null);
  const generatorGroups = [...groupBy(determined, g => g.typePath).values()].map(
    (group): GeneratorGroup => {
      const measured = group.flatMap(g => (g.state ? [{ state: g.state }] : []));
      return {
        building: group[0].building,
        modded: group[0].modded,
        machines: group.length,
        ...(measured.length > 0 && { states: countStates(measured) }),
        capacityMW: roundTo(total(group, g => g.capacityMW ?? 0), 1),
        averageCapacityMW: roundTo(total(group, g => g.averageMW), 1),
        basis: group[0].basis,
      };
    },
  );
  const undetermined = [
    ...groupBy(generators.filter(g => g.capacityMW === null), g => g.typePath).values(),
  ].map(group => ({
    building: group[0].building,
    typePath: group[0].typePath,
    machines: group.length,
    reason: 'No rated output in the game data and none stored in the save. Not in the totals.',
  }));

  const boost = AUGMENTER_BOOST * augmenters + MATRIX_BOOST * fueled;
  const boosted = (generatorMW: number) =>
    (generatorMW + AUGMENTER_BASE_MW * augmenters) * (1 + boost);
  const capacity = boosted(total(determined, g => g.capacityMW ?? 0));
  const averageCapacity = boosted(total(determined, g => g.averageMW));

  const unknownDraw = total(unknown, u => u.drawMW);
  const nameplate = total(machines, m => m.nameplateMW) + total(others, o => o.nameplateMW) + unknownDraw;
  const averageLoad = total(machines, m => m.averageMW) + total(others, o => o.averageMW) + unknownDraw;
  const consumers = [
    ...machines.map(m => ({ ...m, building: displayName(m.reading.classId) })),
    ...others,
  ];

  return {
    generation: {
      generators: generatorGroups.sort((a, b) => b.capacityMW - a.capacityMW),
      undetermined,
      augmenters: {
        count: augmenters,
        fueled,
        baseMW: AUGMENTER_BASE_MW * augmenters,
        boostPercent: roundTo(boost * 100, 1),
      },
      totalCapacityMW: roundTo(capacity, 1),
      totalAverageCapacityMW: roundTo(averageCapacity, 1),
    },
    consumption: {
      machines: {
        machines: machines.length,
        states: countStates(machines.map(m => m.reading)),
        nameplateMW: roundTo(total(machines, m => m.nameplateMW), 1),
        averageLoadMW: roundTo(total(machines, m => m.averageMW), 1),
      },
      other: {
        buildings: others.length,
        nameplateMW: roundTo(total(others, o => o.nameplateMW), 1),
        drawAtSaveMW: roundTo(total(others, o => o.averageMW), 1),
      },
      withoutRecipe,
      byBuilding: Object.fromEntries(
        [...groupBy(consumers, c => c.building)]
          .map(([building, group]) => ({
            building,
            count: group.length,
            nameplateMW: roundTo(total(group, c => c.nameplateMW), 1),
            averageLoadMW: roundTo(total(group, c => c.averageMW), 1),
          }))
          .sort((a, b) => b.nameplateMW - a.nameplateMW)
          .map(({ building, ...stats }) => [building, stats]),
      ),
      unknownRating: Object.fromEntries(
        [...groupBy(unknown, u => u.building)].map(([building, group]) => [
          building,
          { count: group.length, drawAtSaveMW: roundTo(total(group, u => u.drawMW), 1) },
        ]),
      ),
      totalNameplateMW: roundTo(nameplate, 1),
      totalAverageLoadMW: roundTo(averageLoad, 1),
    },
    headroom: {
      ifEverythingRunsMW: roundTo(capacity - nameplate, 1),
      atAverageLoadMW: roundTo(averageCapacity - averageLoad, 1),
    },
    powerGrids: context.gridCount,
    assumptions: [
      'All generators and consumers are treated as one grid. If powerGrids is above 1, the totals and the augmenter boost can be too high for any single grid.',
      'Machine average load is nameplate x uptime over the last measurement window (about 5 minutes). Paused and unmeasured machines count as 0, and standby draw is ignored.',
      'Other buildings (sinks, pumps, stations) have no uptime data, so their average is the draw when the game saved. Train platforms only draw while loading, so this can miss them.',
      'Each augmenter adds 500 MW and 10% of total generation including the augmenters themselves, or 30% while it holds Alien Power Matrix. Percentages from several augmenters are added together.',
      'Modded turbines count at the output stored in the save. Wind output varies.',
      'Locomotives, vehicles, lights and batteries are left out. Default game power settings are assumed.',
    ],
  };
}
