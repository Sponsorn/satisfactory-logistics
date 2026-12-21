import { analyzeSource, type SourceRow } from './analyzeSource';
import { scaleCosts } from './costs';
import { boundsOf } from './geometry';
import { multiply, pitchQuat, rotate, yawQuat } from './math';
import { BlueprintPath, offsetRadius, type PathPart } from './path';
import { classOf } from './pieces';
import { LEVEL, layTrack } from './tracks';
import type { BlueprintData, BlueprintObject, BlueprintSpec } from './types';

const GRID_CM = 800;
const MAX_PIECES = 3000;
const MAX_GRADE = Math.tan((25 * Math.PI) / 180);
/** Wide pieces overlap in bends; thin ones may leave hairline gaps instead. */
const WIDE_CM = 100;

/** Builds a new blueprint by running a straight design along a path. */
export function generateBlueprint(
  source: BlueprintData,
  name: string,
  spec: BlueprintSpec,
): { blueprint: BlueprintData; warnings: string[] } {
  validate(spec);
  const design = analyzeSource(source);
  const path = new BlueprintPath(spec);
  const warnings = [...design.warnings];

  for (const part of path.parts) {
    if (part.angle !== 0 && part.radius <= design.halfWidth) {
      throw new Error(
        `Radius must be larger than ${design.halfWidth / 100} m, half the width of the design`,
      );
    }
  }
  const pieceEstimate = design.rows.reduce(
    (sum, row) =>
      sum + (path.length / design.length) * Math.max(1, row.positions.length),
    0,
  );
  if (pieceEstimate > MAX_PIECES) {
    throw new Error('That path is too long for one blueprint');
  }

  const objects: BlueprintObject[] = [];
  const connections: BlueprintObject[] = [];
  let nextId = 2147000000;
  const instanceName = (o: BlueprintObject) =>
    `${LEVEL}:PersistentLevel.${classOf(o)}_${nextId--}`;

  // Slopes tilt the design around the rail or, without one, its highest piece.
  const pivotZ =
    design.tracks[0]?.z ?? Math.max(...design.rows.map(row => row.z));

  const place = (row: SourceRow, part: PathPart, u: number, lower: number) => {
    const p = path.at(part, u, row.offset);
    const tilt = multiply(yawQuat(p.heading), pitchQuat(p.pitch));
    const up = rotate(tilt, { x: 0, y: 0, z: row.z - pivotZ });
    const o = structuredClone(row.template);
    o.instanceName = instanceName(o);
    o.transform = {
      rotation: multiply(tilt, row.rotation),
      translation: {
        x: p.x + up.x,
        y: p.y + up.y,
        z: pivotZ + p.z + up.z - lower,
      },
      scale3d: { ...row.template.transform!.scale3d },
    };
    objects.push(o);
  };

  const fillPart = (row: SourceRow, part: PathPart) => {
    const wide = row.across > WIDE_CM;
    const stretch = Math.hypot(1, path.maxGrade);
    const outer = offsetRadius(part, row.offset) + row.across / 2;
    const needed =
      part.angle === 0
        ? (part.length * stretch) / row.along
        : (Math.abs(part.angle) * stretch) /
          (2 * Math.atan(row.along / 2 / outer));
    const count = Math.max(1, Math.ceil(needed - (wide ? 0.001 : 0.25)));
    const overlaps = part.angle !== 0 || count - needed > 0.01;
    for (let i = 0; i < count; i++) {
      // Coplanar overlaps flicker in game, so neighbours differ by 1 cm.
      const lower = wide && overlaps ? 1 + (i % 2) : 0;
      place(row, part, (i + 0.5) / count, lower);
    }
  };

  const repeats = Math.max(1, Math.round(path.length / design.length));
  for (const row of design.rows) {
    if (row.continuous) {
      for (const part of path.parts) fillPart(row, part);
      continue;
    }
    for (let i = 0; i < repeats; i++) {
      for (const position of row.positions) {
        const { part, u } = path.locate(
          ((i + position) * path.length) / repeats,
        );
        place(row, part, u, 0);
      }
    }
  }

  const laid = design.tracks.map(t => layTrack(t, path, instanceName));
  for (const t of laid) {
    objects.push(...t.pieces);
    connections.push(...t.connections);
  }
  if (laid.some(t => t.tight)) {
    warnings.push(
      'A track bends tighter than 16 m, so trains may not run on it',
    );
  }
  if (laid.some(t => t.short)) {
    warnings.push(
      'Some track pieces are shorter than 12 m, which may not work in game',
    );
  }
  if (path.maxGrade > MAX_GRADE) {
    const degrees = Math.round((Math.atan(path.maxGrade) * 180) / Math.PI);
    warnings.push(`The slope peaks at ${degrees}°, which may be too steep`);
  }

  align(objects, design.origin, Math.min(0, path.rise));

  const blueprint: BlueprintData = {
    ...structuredClone({ ...source, objects: [] }),
    name,
    objects: [...objects, ...connections],
  };
  blueprint.config.description = describe(spec, source.name);
  blueprint.header.itemCosts = scaleCosts(source, objects);

  const { x, y } = source.header.designerDimension;
  const b = boundsOf(objects);
  if (b.maxX - b.minX > x * GRID_CM || b.maxY - b.minY > y * GRID_CM) {
    warnings.push(
      `Larger than the ${x * 8} m designer. Place it from the build menu, because the Blueprint Designer may not open it.`,
    );
  }
  return { blueprint, warnings };
}

function validate(spec: BlueprintSpec) {
  if (spec.segments.length === 0) throw new Error('Add at least one segment');
  for (const s of spec.segments) {
    const values = 'angle' in s ? [s.angle, s.radius] : [s.length];
    if (!values.every(Number.isFinite)) {
      throw new Error('Segment values must be numbers');
    }
    if ('angle' in s) {
      if (s.angle === 0 || Math.abs(s.angle) > 360) {
        throw new Error('Angles must be between 1 and 360 degrees');
      }
      if (s.radius <= 0) throw new Error('Radius must be above 0');
    } else if (s.length <= 0) {
      throw new Error('Length must be above 0');
    }
  }
  if (!Number.isFinite(spec.rise ?? 0))
    throw new Error('Rise must be a number');
}

/** Centers the result without leaving the source's 8 m grid. */
function align(
  objects: BlueprintObject[],
  origin: { x: number; y: number },
  lowest: number,
) {
  const b = boundsOf(objects);
  const shift = (middle: number, base: number) =>
    base - Math.round((middle + base) / GRID_CM) * GRID_CM;
  const dx = shift((b.minX + b.maxX) / 2, origin.x);
  const dy = shift((b.minY + b.maxY) / 2, origin.y);
  for (const o of objects) {
    const t = o.transform!.translation;
    t.x += dx;
    t.y += dy;
    t.z -= lowest;
  }
}

// ASCII only: the file format switches encoding for other characters.
function describe(spec: BlueprintSpec, sourceName: string): string {
  const parts = spec.segments.map(s =>
    'angle' in s
      ? `${Math.abs(s.angle)} deg ${s.angle > 0 ? 'right' : 'left'}, ${s.radius} m radius`
      : `${s.length} m straight`,
  );
  if (spec.rise) parts.push(`${spec.rise} m rise`);
  return `${parts.join(' + ')}. Made from ${sourceName}`.replace(
    /[^\x20-\x7e]/g,
    '',
  );
}
