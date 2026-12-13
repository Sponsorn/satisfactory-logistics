import { describe, expect, test } from 'vitest';
import {
  clusterMachines,
  type MachineLocation,
  readMachineLocation,
} from './locations';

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
      x: 123.5,
      y: -67.9,
      z: 2.5,
    });
  });

  test('returns null for logistics pieces such as conveyor belts', () => {
    // Arrange
    const obj = {
      typePath:
        '/Game/FactoryGame/Buildable/Factory/ConveyorBeltMk1/Build_ConveyorBeltMk1.Build_ConveyorBeltMk1_C',
      transform: { translation: { x: 0, y: 0, z: 0 } },
    };

    // Act
    const result = readMachineLocation(obj);

    // Assert
    expect(result).toBeNull();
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
