import { trackLine } from './geometry';
import { classOf, isTrack, pieceInfo } from './pieces';
import type { BlueprintData, BlueprintObject, BlueprintRef } from './types';

/** Track costs are charged per 12 m of rail. */
export const TRACK_MESH_CM = 1200;

function trackLength(track: BlueprintObject): number {
  const line = trackLine(track);
  return line
    .slice(1)
    .reduce(
      (sum, p, i) => sum + Math.hypot(p[0] - line[i][0], p[1] - line[i][1]),
      0,
    );
}

function estimateCosts(objects: BlueprintObject[]): Record<string, number> {
  const total: Record<string, number> = {};
  for (const o of objects) {
    if (!o.transform) continue;
    const times = isTrack(o)
      ? Math.max(1, Math.round(trackLength(o) / TRACK_MESH_CM))
      : 1;
    for (const [id, n] of Object.entries(pieceInfo(classOf(o)).cost ?? {})) {
      total[id] = (total[id] ?? 0) + n * times;
    }
  }
  return total;
}

/** Scales the game's own totals, since costs in the docs can lag behind it. */
export function scaleCosts(
  source: BlueprintData,
  objects: BlueprintObject[],
): [BlueprintRef, number][] {
  const before = estimateCosts(source.objects);
  const after = estimateCosts(objects);
  const count = (list: BlueprintObject[]) =>
    list.filter(o => o.transform).length;
  const fallback = count(objects) / count(source.objects);
  return source.header.itemCosts.map(([ref, amount]) => {
    const id = ref.pathName.split('.').pop() ?? '';
    const ratio = before[id] ? (after[id] ?? 0) / before[id] : fallback;
    return [{ ...ref }, Math.max(1, Math.round(amount * ratio))];
  });
}
