import { describe, expect, test } from 'vitest';
import { createSaveContext } from './machineStats';
import {
  clusterMachines,
  type MachineLocation,
  readLightweightLocations,
  readMachineLocation,
} from './locations';
import { num, ref, saveObject, uptime } from './testObjects';

function machine(
  x: number,
  y: number,
  overrides: Partial<MachineLocation> = {},
): MachineLocation {
  return {
    building: 'Smelter',
    category: 'production',
    x,
    y,
    z: 0,
    ...overrides,
  };
}

describe('readMachineLocation', () => {
  test('converts a production machine to meters with its recipe and clock', () => {
    // Arrange
    const obj = {
      typePath:
        '/Game/FactoryGame/Buildable/Factory/SmelterMk1/Build_SmelterMk1.Build_SmelterMk1_C',
      transform: { translation: { x: 12345, y: -6789, z: 250 } },
      properties: {
        mCurrentRecipe: {
          value: {
            pathName:
              '/Game/FactoryGame/Recipes/Smelter/Recipe_IngotIron.Recipe_IngotIron_C',
          },
        },
        mCurrentPotential: { value: 1.5 },
      },
    };

    // Act
    const result = readMachineLocation(obj);

    // Assert
    expect(result).toEqual({
      building: 'Smelter',
      category: 'production',
      recipe: 'Iron Ingot',
      product: 'Iron Ingot',
      clockPercent: 150,
      state: 'noHistory',
      nominalOutputPerMin: 45,
      x: 123.5,
      y: -67.9,
      z: 2.5,
    });
  });

  test('adds uptime and estimated output to a machine with history', () => {
    // Arrange
    const smelter = saveObject('Build_SmelterMk1_C', {
      mCurrentRecipe: ref('Recipe_IngotIron_C'),
      ...uptime(0.5),
    });

    // Act
    const result = readMachineLocation(smelter);

    // Assert
    expect(result).toMatchObject({
      state: 'running',
      uptimePercent: 50,
      nominalOutputPerMin: 30,
      estimatedOutputPerMin: 15,
    });
  });

  test('describes a miner by its resource, purity and clock', () => {
    // Arrange
    const miner = saveObject('Build_MinerMk1_C', {
      mExtractableResource: ref('BP_ResourceNode624'),
      mCurrentPotential: num(2),
      ...uptime(0),
    });

    // Act
    const result = readMachineLocation(miner, createSaveContext([]));

    // Assert
    expect(result).toMatchObject({
      product: 'Sulfur',
      purity: 'pure',
      clockPercent: 200,
      state: 'idle',
      estimatedOutputPerMin: 0,
    });
    expect(result?.recipe).toBeUndefined();
  });

  test('reports conveyor belts as logistics', () => {
    // Arrange
    const obj = { typePath: '/Game/FactoryGame/Buildable/Factory/ConveyorBeltMk1/Build_ConveyorBeltMk1.Build_ConveyorBeltMk1_C', transform: { translation: { x: 1000, y: 0, z: 0 } } };

    // Act
    const result = readMachineLocation(obj);

    // Assert
    expect(result).toEqual({ building: 'Conveyor Belt Mk.1', category: 'logistics', x: 10, y: 0, z: 0 });
  });

  test('reports train stations as transport', () => {
    const obj = { typePath: '/Game/FactoryGame/Buildable/Factory/Train/Station/Build_TrainStation.Build_TrainStation_C', transform: { translation: { x: 0, y: 0, z: 0 } } };

    const result = readMachineLocation(obj);

    expect(result).toMatchObject({ building: 'Train Station', category: 'transport' });
  });

  test('keeps power poles apart from generators', () => {
    const pole = { typePath: '/Game/FactoryGame/Buildable/Factory/PowerPoleMk1/Build_PowerPoleMk1.Build_PowerPoleMk1_C', transform: { translation: { x: 0, y: 0, z: 0 } } };
    const generator = { typePath: '/Game/FactoryGame/Buildable/Factory/GeneratorCoal/Build_GeneratorCoal.Build_GeneratorCoal_C', transform: { translation: { x: 0, y: 0, z: 0 } } };

    const results = [readMachineLocation(pole), readMachineLocation(generator)];

    expect(results.map(r => r?.category)).toEqual(['power_network', 'power']);
  });

  test('names a buildable missing from the catalog from its class id', () => {
    const obj = { typePath: '/Game/FactoryGame/Buildable/Building/Foundation/Build_Foundation_Test.Build_Foundation_Test_C', transform: { translation: { x: 0, y: 0, z: 0 } } };

    const result = readMachineLocation(obj);

    expect(result).toMatchObject({ building: 'Foundation Test', category: 'foundation' });
  });

  test('splits camel-case class ids into words', () => {
    const obj = { typePath: '/Game/FactoryGame/Buildable/Factory/Train/Track/Build_RailroadTrackIntegrated.Build_RailroadTrackIntegrated_C', transform: { translation: { x: 0, y: 0, z: 0 } } };

    expect(readMachineLocation(obj)?.building).toBe('Railroad Track Integrated');
  });

  test('returns null for objects that are not buildables', () => {
    const obj = { typePath: '/Game/FactoryGame/Character/Player/Char_Player.Char_Player_C', transform: { translation: { x: 0, y: 0, z: 0 } } };

    expect(readMachineLocation(obj)).toBeNull();
  });

  test('returns null when the object has no position', () => {
    // Arrange
    const obj = {
      typePath:
        '/Game/FactoryGame/Buildable/Factory/SmelterMk1/Build_SmelterMk1.Build_SmelterMk1_C',
    };

    // Act
    const result = readMachineLocation(obj);

    // Assert
    expect(result).toBeNull();
  });
});

describe('clusterMachines', () => {
  test('puts machines within the radius of each other into one area', () => {
    // Arrange: a chain where each machine is 60 m from the next, so the
    // ends are 120 m apart but still linked through the middle one.
    const machines = [machine(0, 0), machine(60, 0), machine(120, 0)];

    // Act
    const areas = clusterMachines(machines, 100);

    // Assert
    expect(areas).toHaveLength(1);
    expect(areas[0].machineCount).toBe(3);
  });

  test('splits machines farther apart than the radius into separate areas', () => {
    // Arrange
    const machines = [machine(0, 0), machine(10, 0), machine(1000, 1000)];

    // Act
    const areas = clusterMachines(machines, 100);

    // Assert
    expect(areas.map(a => a.machineCount)).toEqual([2, 1]);
  });

  test('summarizes each area with its center, bounds and recipe counts', () => {
    // Arrange
    const machines = [
      machine(0, 0, { recipe: 'Iron Ingot', product: 'Iron Ingot' }),
      machine(20, 40, { recipe: 'Iron Ingot', product: 'Iron Ingot' }),
      machine(40, 20, {
        building: 'Constructor',
        recipe: 'Iron Rod',
        product: 'Iron Rod',
      }),
    ];

    // Act
    const [area] = clusterMachines(machines, 100);

    // Assert
    expect(area.center).toEqual({ x: 20, y: 20, z: 0 });
    expect(area.bounds).toEqual({ minX: 0, maxX: 40, minY: 0, maxY: 40 });
    expect(area.buildings).toEqual({ Smelter: 2, Constructor: 1 });
    expect(area.recipes).toEqual([
      { recipe: 'Iron Ingot', building: 'Smelter', machines: 2 },
      { recipe: 'Iron Rod', building: 'Constructor', machines: 1 },
    ]);
  });

  test('orders areas from most to fewest machines and numbers them', () => {
    // Arrange
    const machines = [
      machine(5000, 0),
      machine(0, 0),
      machine(10, 0),
      machine(20, 0),
    ];

    // Act
    const areas = clusterMachines(machines, 100);

    // Assert
    expect(areas.map(a => [a.id, a.machineCount])).toEqual([
      [1, 3],
      [2, 1],
    ]);
  });
});

describe('readLightweightLocations', () => {
  test('returns one location per foundation instance in the lightweight subsystem', () => {
    // Arrange
    const subsystem = {
      typePath: '/Script/FactoryGame.FGLightweightBuildableSubsystem',
      specialProperties: {
        type: 'BuildableSubsystemSpecialProperties',
        buildables: [
          {
            typeReference: {
              pathName:
                '/Game/FactoryGame/Buildable/Building/Foundation/Build_Foundation_Test.Build_Foundation_Test_C',
            },
            instances: [
              { transform: { translation: { x: 100, y: 200, z: 0 } } },
              { transform: { translation: { x: 900, y: 200, z: 0 } } },
            ],
          },
        ],
      },
    };

    // Act
    const result = readLightweightLocations(subsystem);

    // Assert
    expect(result).toEqual([
      { building: 'Foundation Test', category: 'foundation', x: 1, y: 2, z: 0 },
      { building: 'Foundation Test', category: 'foundation', x: 9, y: 2, z: 0 },
    ]);
  });

  test('returns nothing for other objects', () => {
    expect(readLightweightLocations({ typePath: '/Script/FactoryGame.FGRecipeManager' })).toEqual([]);
  });
});
