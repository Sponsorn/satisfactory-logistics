import { multiply, rotate, yawQuat } from './math';
import { classOf, footprintCorners, isTrack } from './pieces';
import type { BlueprintData, BlueprintObject, Quat, Vec3 } from './types';

/** Identical pieces repeated along the travel direction. */
export interface SourceRow {
  template: BlueprintObject;
  rotation: Quat;
  /** Distance right of the design's center, cm. */
  offset: number;
  z: number;
  /** Footprint along and across the travel direction, cm. */
  along: number;
  across: number;
  /** Pieces that touch end to end, like foundations. The rest are spaced out. */
  continuous: boolean;
  /** Positions from the start of the design, 0 to 1. */
  positions: number[];
}

export interface SourceTrack {
  template: BlueprintObject;
  offset: number;
  z: number;
}

export interface SourceDesign {
  length: number;
  halfWidth: number;
  /** Where the design starts, used to keep results on the same 8 m grid. */
  origin: { x: number; y: number };
  rows: SourceRow[];
  tracks: SourceTrack[];
  warnings: string[];
}

interface Placed {
  object: BlueprintObject;
  rotation: Quat;
  position: Vec3;
}

const TOUCHING_CM = 5;

const toPlaced = (object: BlueprintObject): Placed => ({
  object,
  rotation: object.transform!.rotation,
  position: object.transform!.translation,
});

function trackPoints(track: BlueprintObject): Vec3[] {
  const { rotation, translation: t } = track.transform!;
  return track.properties.mSplineData.values.map((v: any) => {
    const p = rotate(rotation, v.properties.Location.value);
    return { x: t.x + p.x, y: t.y + p.y, z: t.z + p.z };
  });
}

function extents(placed: Placed[], points: Vec3[]) {
  const b = { minX: 1e9, minY: 1e9, maxX: -1e9, maxY: -1e9 };
  const add = (x: number, y: number) => {
    b.minX = Math.min(b.minX, x);
    b.maxX = Math.max(b.maxX, x);
    b.minY = Math.min(b.minY, y);
    b.maxY = Math.max(b.maxY, y);
  };
  for (const { object, rotation, position } of placed) {
    for (const [x, y] of footprintCorners(classOf(object), rotation)) {
      add(position.x + x, position.y + y);
    }
  }
  for (const p of points) add(p.x, p.y);
  return b;
}

/** Track direction decides; without track, the longer side of the design. */
function runsAlongY(objects: BlueprintObject[]): boolean {
  const track = objects.find(isTrack);
  if (track) {
    const points = trackPoints(track);
    const end = points[points.length - 1];
    return Math.abs(end.y - points[0].y) > Math.abs(end.x - points[0].x);
  }
  const b = extents(objects.map(toPlaced), []);
  return b.maxY - b.minY > b.maxX - b.minX;
}

/** Reads a straight blueprint as a cross-section that can follow any path. */
export function analyzeSource(source: BlueprintData): SourceDesign {
  const entities = source.objects.filter(o => o.transform);
  const supported = entities.filter(o => isTrack(o) || !o.components?.length);
  const skipped = entities.filter(o => !supported.includes(o));
  const warnings: string[] = [];
  if (skipped.length > 0) {
    const kinds = [...new Set(skipped.map(classOf))].join(', ');
    warnings.push(
      `${skipped.length} connected pieces were left out, add them by hand: ${kinds}`,
    );
  }
  if (supported.length === 0) {
    throw new Error(`"${source.name}" has no pieces that can be repeated`);
  }

  // Work with travel along +x; a quarter turn maps +y travel onto it.
  const turned = runsAlongY(supported);
  const turn = (p: Vec3): Vec3 => (turned ? { x: p.y, y: -p.x, z: p.z } : p);
  const turnQuat = yawQuat(turned ? -Math.PI / 2 : 0);

  const lines = supported.filter(isTrack).map(object => ({
    object,
    points: trackPoints(object).map(turn),
  }));
  for (const { points } of lines) {
    const straight = points.every(
      p => Math.abs(p.y - points[0].y) < 5 && Math.abs(p.z - points[0].z) < 5,
    );
    if (!straight) {
      throw new Error(
        `"${source.name}" already bends or slopes. Use a straight, level design as the source.`,
      );
    }
  }

  const placed = supported
    .filter(o => !isTrack(o))
    .map(toPlaced)
    .map(p => ({
      ...p,
      rotation: multiply(turnQuat, p.rotation),
      position: turn(p.position),
    }));
  const box = extents(
    placed,
    lines.flatMap(l => l.points),
  );
  // Rounding hides the few cm that barriers stick out past a deck edge.
  const start = Math.round(box.minX / 100) * 100;
  const length = Math.round(box.maxX / 100) * 100 - start;
  const center = Math.round((box.minY + box.maxY) / 200) * 100;

  const groups = new Map<string, Placed[]>();
  for (const p of placed) {
    const forward = rotate(p.rotation, { x: 100, y: 0, z: 0 });
    const up = rotate(p.rotation, { x: 0, y: 0, z: 100 });
    const key = [
      p.object.typePath,
      ...[p.position.y, p.position.z].map(Math.round),
      ...[forward, up].flatMap(v =>
        [v.x, v.y, v.z].map(n => Math.round(n) + 0),
      ),
      JSON.stringify(p.object.properties.mCustomizationData?.value ?? null),
    ].join('|');
    groups.set(key, [...(groups.get(key) ?? []), p]);
  }

  const rows = [...groups.values()].map((group): SourceRow => {
    group.sort((a, b) => a.position.x - b.position.x);
    const first = group[0];
    const last = group[group.length - 1];
    const corners = footprintCorners(classOf(first.object), first.rotation);
    const along = 2 * Math.max(...corners.map(c => c[0]));
    const across = 2 * Math.max(...corners.map(c => c[1]));
    const touching = group.every(
      (p, i) =>
        i === 0 ||
        p.position.x - group[i - 1].position.x <= along + TOUCHING_CM,
    );
    const covered = last.position.x - first.position.x + along;
    return {
      template: first.object,
      rotation: first.rotation,
      offset: first.position.y - center,
      z: first.position.z,
      along,
      across,
      continuous: touching && covered >= 0.9 * length,
      positions: group.map(p => (p.position.x - start) / length),
    };
  });

  const tracks: SourceTrack[] = [];
  for (const { object, points } of lines) {
    const offset = points[0].y - center;
    const z = points[0].z;
    const known = tracks.some(
      t => Math.abs(t.offset - offset) < 5 && Math.abs(t.z - z) < 5,
    );
    if (!known) tracks.push({ template: object, offset, z });
  }

  return {
    length,
    halfWidth: (box.maxY - box.minY) / 2,
    origin: { x: start, y: center },
    rows,
    tracks,
    warnings,
  };
}
