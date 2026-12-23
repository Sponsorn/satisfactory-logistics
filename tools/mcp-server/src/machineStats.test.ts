import { describe, expect, test } from 'vitest';
import {
  createSaveContext,
  readMachine,
  readState,
  readUptime,
  summarizeProduction,
} from './machineStats';
import { boolTag, num, ref, saveObject, uptime } from './testObjects';

const context = createSaveContext([]);
const ingotSmelter = (properties = {}) =>
  saveObject('Build_SmelterMk1_C', { mCurrentRecipe: ref('Recipe_IngotIron_C'), ...properties });

describe('readUptime', () => {
  test('uses the last completed measurement window', () => {
    // Arrange
    const properties = {
      ...uptime(0.5),
      mCurrentProductivityMeasurementProduceDuration: num(100),
      mCurrentProductivityMeasurementDuration: num(100),
    };

    // Act
    const result = readUptime(properties);

    // Assert
    expect(result).toBe(0.5);
  });

  test('falls back to the window in progress when no window has completed', () => {
    // Arrange
    const properties = {
      mCurrentProductivityMeasurementProduceDuration: num(30),
      mCurrentProductivityMeasurementDuration: num(120),
    };

    // Act
    const result = readUptime(properties);

    // Assert
    expect(result).toBe(0.25);
  });

  test('treats a missing produce duration as zero when the window has a duration', () => {
    // Arrange
    const properties = { mLastProductivityMeasurementDuration: num(300) };

    // Act
    const result = readUptime(properties);

    // Assert
    expect(result).toBe(0);
  });

  test('returns null when the machine has no measurement history', () => {
    expect(readUptime({})).toBeNull();
  });

  test('caps uptime at 100% when the produce duration overshoots the window', () => {
    // Arrange
    const properties = {
      mLastProductivityMeasurementProduceDuration: num(300.4),
      mLastProductivityMeasurementDuration: num(300),
    };

    // Act
    const result = readUptime(properties);

    // Assert
    expect(result).toBe(1);
  });
});

describe('readState', () => {
  test.each([
    ['running', uptime(0.4)],
    ['idle', uptime(0)],
    ['idle', uptime(0.004)],
    ['noHistory', {}],
  ] as const)('reports %s from the measured uptime', (expected, properties) => {
    expect(readState(properties)).toBe(expected);
  });

  test('reports paused from the tag flag even though the parsed value is false', () => {
    // Arrange
    const properties = { ...uptime(1), mIsProductionPaused: boolTag(true) };

    // Act
    const result = readState(properties);

    // Assert
    expect(result).toBe('paused');
  });

  test('does not report paused when the pause flag is really false', () => {
    // Arrange
    const properties = { mIsProductionPaused: boolTag(false) };

    // Act
    const result = readState(properties);

    // Assert
    expect(result).toBe('noHistory');
  });
});

describe('readMachine', () => {
  test('scales a miner by node purity, clock and uptime', () => {
    // Arrange
    const miner = saveObject('Build_MinerMk2_C', {
      mExtractableResource: ref('BP_ResourceNode624'),
      mCurrentPotential: num(1.5),
      ...uptime(0.5),
    });

    // Act
    const result = readMachine(miner, context);

    // Assert
    expect(result).toMatchObject({
      productId: 'Desc_Sulfur_C',
      purity: 'pure',
      nominalPerMin: 360,
      estimatedPerMin: 180,
    });
  });

  test('reads a water extractor even though its water volume is not a known node', () => {
    // Arrange
    const pump = saveObject('Build_WaterPump_C', {
      mExtractableResource: ref('FGWaterVolume_1'),
      ...uptime(1),
    });

    // Act
    const result = readMachine(pump, context);

    // Assert
    expect(result).toMatchObject({ productId: 'Desc_Water_C', nominalPerMin: 120 });
    expect(result?.purity).toBeUndefined();
  });

  test('leaves the rate unknown for a miner on a node missing from the map data', () => {
    // Arrange
    const miner = saveObject('Build_MinerMk1_C', {
      mExtractableResource: ref('BP_ModdedNode1'),
      ...uptime(1),
    });

    // Act
    const result = readMachine(miner, context);

    // Assert
    expect(result).toMatchObject({ state: 'running', nominalPerMin: null, estimatedPerMin: null });
  });

  test('includes the somersloop boost in the output', () => {
    // Arrange
    const smelter = ingotSmelter({ mCurrentProductionBoost: num(2), ...uptime(1) });

    // Act
    const result = readMachine(smelter, context);

    // Assert
    expect(result?.nominalPerMin).toBe(60);
  });

  test('marks a machine that belongs to no power circuit', () => {
    // Arrange
    const wired = ingotSmelter();
    wired.components = [{ pathName: 'wired.PowerConnection' }];
    const unwired = ingotSmelter();
    unwired.components = [{ pathName: 'unwired.PowerConnection' }];
    const circuit = {
      typePath: '/Script/FactoryGame.FGPowerCircuit',
      properties: { mComponents: { values: [{ pathName: 'wired.PowerConnection' }] } },
    };
    const withCircuit = createSaveContext([circuit]);

    // Act
    const results = [wired, unwired].map(o => readMachine(o, withCircuit)?.onPowerGrid);

    // Assert
    expect(results).toEqual([true, false]);
  });
});

describe('summarizeProduction', () => {
  const summarize = (objects: ReturnType<typeof saveObject>[]) =>
    summarizeProduction(objects.map(o => readMachine(o, context)).filter(m => m !== null));

  test('weights line uptime by clock speed', () => {
    // Arrange
    const objects = [
      ingotSmelter({ mCurrentPotential: num(2), ...uptime(1) }),
      ingotSmelter({ mCurrentPotential: num(0.5), ...uptime(0) }),
    ];

    // Act
    const [line] = summarize(objects).production;

    // Assert
    expect(line).toMatchObject({
      machines: 2,
      uptimePercent: 80,
      nominalOutputPerMin: 75,
      estimatedOutputPerMin: 60,
    });
  });

  test('counts machine states per line and assumes no output from paused or unmeasured machines', () => {
    // Arrange
    const objects = [
      ingotSmelter(uptime(1)),
      ingotSmelter(uptime(0)),
      ingotSmelter({ ...uptime(1), mIsProductionPaused: boolTag(true) }),
      ingotSmelter(),
    ];

    // Act
    const [line] = summarize(objects).production;

    // Assert
    expect(line.states).toEqual({ running: 1, idle: 1, paused: 1, noHistory: 1 });
    expect(line.uptimePercent).toBe(50);
    expect(line.estimatedOutputPerMin).toBe(30);
  });

  test('reports null uptime when no machine on the line has history', () => {
    // Act
    const [line] = summarize([ingotSmelter()]).production;

    // Assert
    expect(line.uptimePercent).toBeNull();
  });

  test('groups extractors by building and resource, apart from recipe lines', () => {
    // Arrange
    const objects = [
      ingotSmelter(uptime(1)),
      saveObject('Build_MinerMk1_C', { mExtractableResource: ref('BP_ResourceNode624'), ...uptime(0.5) }),
      saveObject('Build_WaterPump_C', { mExtractableResource: ref('FGWaterVolume_1'), ...uptime(1) }),
    ];

    // Act
    const { production, extraction } = summarize(objects);

    // Assert
    expect(production).toHaveLength(1);
    expect(extraction).toMatchObject([
      { building: 'Miner Mk.1', resource: 'Sulfur', nominalOutputPerMin: 120, estimatedOutputPerMin: 60 },
      { building: 'Water Extractor', resource: 'Water', estimatedOutputPerMin: 120 },
    ]);
  });

  test('reports how many extractors have an unknown rate', () => {
    // Arrange
    const miner = saveObject('Build_MinerMk1_C', { mExtractableResource: ref('BP_ModdedNode1'), ...uptime(1) });

    // Act
    const [line] = summarize([miner]).extraction;

    // Assert
    expect(line).toMatchObject({ resource: 'unknown', unknownRateMachines: 1 });
  });
});
