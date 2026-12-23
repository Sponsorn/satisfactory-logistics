import type { Purity, WorldResourceNodeType } from '@/recipes/WorldResourceNodes';
import { itemName } from './gameData';
import { displayName } from './locations';
import {
  type MachineState,
  type ResourceNode,
  readState,
  type SaveContext,
} from './machineStats';
import { readNumber, readRefTail, roundTo, type SaveObjectLike, tail } from './saveObjects';

/** Well cores only take a pressurizer and deposits only a portable miner, so both are opt-in. */
const DEFAULT_NODE_TYPES: readonly WorldResourceNodeType[] = ['node', 'frackingSatellite', 'geyser'];

export interface NodeOccupant {
  building: string;
  clockPercent: number;
  state: MachineState;
}

export interface NodeQuery {
  resource: string;
  near: { x: number; y: number };
  purities?: readonly Purity[];
  maxDistanceM?: number;
  status?: 'free' | 'used' | 'any';
  nodeTypes?: readonly WorldResourceNodeType[];
  limit?: number;
}

export interface FoundNode {
  id: string;
  resource: string;
  purity: Purity;
  nodeType: WorldResourceNodeType;
  /** World meters, z is height. */
  x: number;
  y: number;
  z: number | null;
  /** Horizontal distance from the search point. */
  distanceM: number;
  inUse: boolean;
  occupiedBy?: NodeOccupant;
}

/** Buildings standing on a resource node, by node id. */
export function readNodeOccupants(
  objects: readonly SaveObjectLike[],
  context: SaveContext,
): Map<string, NodeOccupant> {
  const occupants = new Map<string, NodeOccupant>();
  for (const obj of objects) {
    const nodeId = readRefTail(obj.properties?.mExtractableResource);
    if (!nodeId || typeof obj.typePath !== 'string' || !context.nodes.has(nodeId)) continue;
    occupants.set(nodeId, {
      building: displayName(tail(obj.typePath)),
      clockPercent: Math.round((readNumber(obj.properties?.mCurrentPotential) ?? 1) * 100),
      state: readState(obj.properties ?? {}),
    });
  }
  return occupants;
}

function resourceName(node: ResourceNode): string {
  return node.nodeType === 'geyser' ? 'Geyser' : itemName(node.resource);
}

function resolveResource(query: string, nodes: readonly ResourceNode[]): string {
  const names = new Map(nodes.map(n => [resourceName(n), n.resource]));
  const wanted = query.trim().toLowerCase();
  for (const [name, id] of names) {
    if (name.toLowerCase() === wanted || id.toLowerCase() === wanted) return id;
  }
  const partial = [...names].filter(([name]) => name.toLowerCase().includes(wanted));
  if (wanted && partial.length === 1) return partial[0][1];
  throw new Error(
    `No resource nodes match "${query}". Available: ${[...names.keys()].sort().join(', ')}`,
  );
}

export function findResourceNodes(
  query: NodeQuery,
  context: SaveContext,
  occupants: ReadonlyMap<string, NodeOccupant>,
): { matching: number; nodes: FoundNode[] } {
  const all = [...context.nodes.values()];
  const resource = resolveResource(query.resource, all);
  const nodeTypes = query.nodeTypes ?? DEFAULT_NODE_TYPES;
  const status = query.status ?? 'any';
  const found: FoundNode[] = [];
  for (const node of all) {
    if (node.resource !== resource || !nodeTypes.includes(node.nodeType)) continue;
    if (query.purities && !query.purities.includes(node.purity)) continue;
    const occupiedBy = occupants.get(node.id);
    const inUse = occupiedBy !== undefined;
    if (status !== 'any' && inUse !== (status === 'used')) continue;
    const distanceM = Math.hypot(node.x / 100 - query.near.x, node.y / 100 - query.near.y);
    if (distanceM > (query.maxDistanceM ?? Number.POSITIVE_INFINITY)) continue;
    found.push({
      id: node.id,
      resource: resourceName(node),
      purity: node.purity,
      nodeType: node.nodeType,
      x: roundTo(node.x / 100, 1),
      y: roundTo(node.y / 100, 1),
      z: node.z === undefined ? null : roundTo(node.z / 100, 1),
      distanceM: roundTo(distanceM, 1),
      inUse,
      ...(occupiedBy && { occupiedBy }),
    });
  }
  found.sort((a, b) => a.distanceM - b.distanceM);
  return { matching: found.length, nodes: found.slice(0, query.limit ?? 20) };
}
