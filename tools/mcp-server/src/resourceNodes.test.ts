import { describe, expect, test } from 'vitest';
import { createSaveContext } from './machineStats';
import { findResourceNodes, readNodeOccupants } from './resourceNodes';
import type { SaveObjectLike } from './saveObjects';
import { num, ref, saveObject, uptime } from './testObjects';

const NEAR_SULFUR = { x: 2465, y: -2770 };

function find(objects: SaveObjectLike[], query: Partial<Parameters<typeof findResourceNodes>[0]> = {}) {
  const context = createSaveContext(objects);
  return findResourceNodes(
    { resource: 'Sulfur', near: NEAR_SULFUR, ...query },
    context,
    readNodeOccupants(objects, context),
  );
}
const miner = (nodeId: string) =>
  saveObject('Build_MinerMk2_C', {
    mExtractableResource: ref(nodeId),
    mCurrentPotential: num(1.5),
    ...uptime(1),
  });

describe('findResourceNodes', () => {
  test('returns the nearest node first, in meters, marked free', () => {
    // Act
    const { nodes } = find([]);

    // Assert
    expect(nodes[0]).toMatchObject({ id: 'BP_ResourceNode624', resource: 'Sulfur', purity: 'pure', inUse: false });
    expect(nodes[0].distanceM).toBeLessThan(5);
    expect(nodes[0].x).toBeCloseTo(NEAR_SULFUR.x, -1);
    expect(nodes[0].z).toEqual(expect.any(Number));
    expect(nodes.map(n => n.distanceM)).toEqual([...nodes.map(n => n.distanceM)].sort((a, b) => a - b));
  });

  test('names the building and clock on a node in use', () => {
    // Act
    const { nodes } = find([miner('BP_ResourceNode624')]);

    // Assert
    expect(nodes[0]).toMatchObject({
      inUse: true,
      occupiedBy: { building: 'Miner Mk.2', clockPercent: 150, state: 'running' },
    });
  });

  test.each([
    ['free', false],
    ['used', true],
  ] as const)('filters to %s nodes', (status, inUse) => {
    // Act
    const { nodes } = find([miner('BP_ResourceNode510')], { status });

    // Assert
    expect(nodes.length).toBeGreaterThan(0);
    expect(nodes.every(n => n.inUse === inUse)).toBe(true);
    expect(nodes.some(n => n.id === 'BP_ResourceNode510')).toBe(inUse);
  });

  test('keeps only nodes with a wanted purity inside the distance limit', () => {
    // Act
    const { nodes } = find([], { resource: 'Iron Ore', purities: ['impure'], maxDistanceM: 1500 });

    // Assert
    expect(nodes.length).toBeGreaterThan(0);
    expect(nodes.every(n => n.purity === 'impure' && n.distanceM <= 1500)).toBe(true);
  });

  test('leaves out well cores unless asked for', () => {
    // Act
    const usual = find([], { resource: 'Nitrogen Gas' });
    const cores = find([], { resource: 'Nitrogen Gas', nodeTypes: ['frackingCore'] });

    // Assert
    expect(usual.nodes.every(n => n.nodeType === 'frackingSatellite')).toBe(true);
    expect(cores.matching).toBe(6);
  });

  test('applies resource and purity changes from a randomized save', () => {
    // Arrange
    const node: SaveObjectLike = {
      typePath: '/Game/FactoryGame/Resource/BP_ResourceNode.BP_ResourceNode_C',
      instanceName: 'Persistent_Level:PersistentLevel.BP_ResourceNode624',
      properties: { mResourceClassOverride: ref('Desc_OreIron_C') },
    };

    // Act
    const { nodes } = find([node], { resource: 'Iron Ore' });

    // Assert
    expect(nodes[0].id).toBe('BP_ResourceNode624');
  });

  test('rejects an unknown resource and lists the valid ones', () => {
    expect(() => find([], { resource: 'Unobtainium' })).toThrow(/Unobtainium.*Sulfur/s);
  });

  test('finds geysers by name', () => {
    expect(find([], { resource: 'geyser' }).matching).toBe(31);
  });
});
