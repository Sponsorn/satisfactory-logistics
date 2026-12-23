import { describe, expect, test } from 'vitest';
import { createSaveContext } from './machineStats';
import { summarizePower } from './power';
import type { Properties, SaveObjectLike } from './saveObjects';
import { boolTag, num, ref, saveObject, uptime } from './testObjects';

let nextId = 0;
/** A building plus the separate powerInfo object the save links to it. */
function withPowerInfo(object: SaveObjectLike, info: Properties): SaveObjectLike[] {
  const instanceName = `powerInfo${nextId++}`;
  return [
    { ...object, properties: { ...object.properties, mPowerInfo: { value: { pathName: instanceName } } } },
    { typePath: '/Script/FactoryGame.FGPowerInfoComponent', instanceName, properties: info },
  ];
}
const summarize = (objects: SaveObjectLike[]) => summarizePower(objects, createSaveContext(objects));

function windTurbine(properties: Properties = {}): SaveObjectLike {
  return {
    ...saveObject('Build_RP_WindTurbine_Mk1_C', properties),
    typePath: '/RefinedPower/Buildables/Factory/WindTurbine_Mk1/Build_RP_WindTurbine_Mk1.Build_RP_WindTurbine_Mk1_C',
  };
}

describe('generation', () => {
  test('scales a vanilla generator by its clock and weights the average by uptime', () => {
    // Arrange
    const objects = [
      saveObject('Build_GeneratorCoal_C', { mCurrentPotential: num(2), ...uptime(1) }),
      saveObject('Build_GeneratorCoal_C', uptime(0)),
    ];

    // Act
    const { generation } = summarize(objects);

    // Assert
    expect(generation.generators).toMatchObject([
      { building: 'Coal-Powered Generator', modded: false, machines: 2, capacityMW: 225, averageCapacityMW: 150 },
    ]);
    expect(generation.totalCapacityMW).toBe(225);
  });

  test('counts modded turbines at the output stored in the save', () => {
    // Arrange
    const objects = [
      ...withPowerInfo(windTurbine({ mTurbinePowerProduction: num(9) }), { mBaseProduction: num(9) }),
      windTurbine({ mTurbinePowerProduction: num(11) }),
    ];

    // Act
    const { generation } = summarize(objects);

    // Assert
    expect(generation.generators).toMatchObject([
      { building: 'RP Wind Turbine Mk1', modded: true, machines: 2, capacityMW: 20, averageCapacityMW: 20 },
    ]);
  });

  test('lists a modded generator without a stored output instead of dropping it', () => {
    // Act
    const { generation } = summarize([windTurbine()]);

    // Assert
    expect(generation.generators).toEqual([]);
    expect(generation.undetermined).toMatchObject([{ building: 'RP Wind Turbine Mk1', machines: 1 }]);
  });

  test('scales a geothermal generator by geyser purity', () => {
    // Arrange
    const geyser = [...createSaveContext([]).nodes.values()].find(n => n.nodeType === 'geyser' && n.purity === 'pure');
    const generator = saveObject('Build_GeneratorGeoThermal_C', { mExtractableResource: ref(geyser?.id ?? '') });

    // Act
    const { generation } = summarize([generator]);

    // Assert
    expect(generation.generators[0].capacityMW).toBe(400);
  });

  test('adds 500 MW and a 10% grid boost for an unfueled augmenter', () => {
    // Arrange
    const objects = [
      saveObject('Build_GeneratorFuel_C', uptime(1)),
      saveObject('Build_GeneratorFuel_C', uptime(1)),
      saveObject('Build_AlienPowerBuilding_C'),
    ];

    // Act
    const { generation } = summarize(objects);

    // Assert
    expect(generation.augmenters).toEqual({ count: 1, fueled: 0, baseMW: 500, boostPercent: 10 });
    expect(generation.totalCapacityMW).toBe(1100);
  });

  test('raises the boost to 30% when the augmenter holds Alien Power Matrix', () => {
    // Arrange
    const augmenter = saveObject('Build_AlienPowerBuilding_C', { mFuelInventory: { value: { pathName: 'fuel' } } });
    const inventory: SaveObjectLike = {
      typePath: '/Script/FactoryGame.FGInventoryComponent',
      instanceName: 'fuel',
      properties: {
        mInventoryStacks: {
          values: [
            {
              properties: {
                Item: { value: { itemReference: { pathName: '/Game/X.Desc_AlienPowerFuel_C' } } },
                NumItems: num(3),
              },
            },
          ],
        },
      },
    };

    // Act
    const { generation } = summarize([augmenter, inventory]);

    // Assert
    expect(generation.augmenters.boostPercent).toBe(30);
    expect(generation.totalCapacityMW).toBe(650);
  });
});

describe('consumption', () => {
  const smelter = (properties: Properties) =>
    saveObject('Build_SmelterMk1_C', { mCurrentRecipe: ref('Recipe_IngotIron_C'), ...properties });

  test('applies the clock exponent to nameplate and uptime to average load', () => {
    // Act
    const { consumption } = summarize([smelter({ mCurrentPotential: num(2), ...uptime(0.5) })]);

    // Assert
    expect(consumption.machines.nameplateMW).toBeCloseTo(4 * 2 ** 1.321929, 1);
    expect(consumption.machines.averageLoadMW).toBeCloseTo(2 * 2 ** 1.321929, 1);
  });

  test('squares the somersloop boost', () => {
    // Act
    const { consumption } = summarize([smelter({ mCurrentProductionBoost: num(2), ...uptime(1) })]);

    // Assert
    expect(consumption.machines.nameplateMW).toBe(16);
  });

  test('keeps paused and unmeasured machines in nameplate but not in average load', () => {
    // Act
    const { consumption } = summarize([
      smelter({ ...uptime(1), mIsProductionPaused: boolTag(true) }),
      smelter({}),
    ]);

    // Assert
    expect(consumption.machines).toMatchObject({ machines: 2, nameplateMW: 8, averageLoadMW: 0 });
  });

  test('uses the recipe range midpoint for variable power machines', () => {
    // Arrange
    const accelerator = saveObject('Build_HadronCollider_C', {
      mCurrentRecipe: ref('Recipe_DarkMatter_C'),
      ...uptime(1),
    });

    // Act
    const { consumption } = summarize([accelerator]);

    // Assert
    expect(consumption.machines.nameplateMW).toBe(1000);
  });

  test('counts other buildings at the draw recorded when the game saved', () => {
    // Arrange
    const objects = [
      ...withPowerInfo(saveObject('Build_ResourceSink_C'), { mTargetConsumption: num(30) }),
      ...withPowerInfo(saveObject('Build_TrainStation_C'), { mTargetConsumption: num(0.1) }),
    ];

    // Act
    const { consumption } = summarize(objects);

    // Assert
    expect(consumption.other).toMatchObject({ buildings: 2, nameplateMW: 80, drawAtSaveMW: 30.1 });
    expect(consumption.totalAverageLoadMW).toBe(30.1);
  });

  test('lists machines that have no recipe set', () => {
    // Act
    const { consumption } = summarize([saveObject('Build_ConstructorMk1_C')]);

    // Assert
    expect(consumption.withoutRecipe).toEqual({ Constructor: 1 });
    expect(consumption.totalNameplateMW).toBe(0);
  });
});
