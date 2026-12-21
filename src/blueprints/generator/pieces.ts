import { rotate } from './math';
import RawPieces from './pieces.json';
import type { BlueprintObject, Quat } from './types';

export interface PieceInfo {
  name: string;
  /** Footprint in cm along the piece's own x and y axes. */
  size: [number, number] | null;
  cost: Record<string, number> | null;
}

const Pieces = RawPieces as unknown as Record<string, PieceInfo>;
const DEFAULT_SIZE: [number, number] = [100, 100];

export const classOf = (object: BlueprintObject) =>
  object.typePath.split('.').pop() ?? object.typePath;

export const pieceInfo = (className: string): PieceInfo =>
  Pieces[className] ?? { name: className, size: null, cost: null };

export const isTrack = (object: BlueprintObject) =>
  classOf(object) === 'Build_RailroadTrack_C';

/** Corners seen from above, relative to the object's position. */
export function outlineOf(object: BlueprintObject): [number, number][] {
  const { rotation } = object.transform!;
  const length = object.properties.mLength?.value;
  if (length === undefined) return footprintCorners(classOf(object), rotation);
  // Beams run forward from their position instead of being centered on it.
  const half = (pieceInfo(classOf(object)).size?.[1] ?? DEFAULT_SIZE[1]) / 2;
  return [
    [length, half],
    [length, -half],
    [0, -half],
    [0, half],
  ].map(([x, y]) => {
    const p = rotate(rotation, { x, y, z: 0 });
    return [p.x, p.y];
  });
}

export function footprintCorners(
  className: string,
  rotation: Quat,
): [number, number][] {
  const [sx, sy] = pieceInfo(className).size ?? DEFAULT_SIZE;
  return [
    [1, 1],
    [1, -1],
    [-1, -1],
    [-1, 1],
  ].map(([i, j]) => {
    const p = rotate(rotation, { x: (i * sx) / 2, y: (j * sy) / 2, z: 0 });
    return [p.x, p.y];
  });
}
