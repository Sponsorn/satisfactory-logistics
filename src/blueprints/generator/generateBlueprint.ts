import { analyzeSource, type SourceRow } from './analyzeSource';
import { scaleCosts } from './costs';
import { boundsOf } from './geometry';
import { multiply, pitchQuat, rotate, yawQuat } from './math';
import { BlueprintPath, offsetRadius, type PathPart } from './path';
import { classOf } from './pieces';
import { LEVEL, layTrack } from './tracks';
import type { BlueprintData, BlueprintObject, BlueprintSpec } from './types';

const GRID_CM = 800;
/** Sides of the Mk.1, Mk.2 and Mk.3 Blueprint Designers, meters. */
const DESIGNER_SIZES = [32, 40, 48];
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
  if (
    spec.ease !== undefined &&
    !(spec.ease > 0 && spec.ease * 200 <= path.length)
  ) {
    throw new Error('Ease must be above 0 and at most half the path');
  }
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

  // Railings follow the bend, so they would come off a squared deck.
  const squareEnds = design.rows.every(row => row.across > WIDE_CM);

  const place = (
    row: SourceRow,
    part: PathPart,
    u: number,
    lower: number,
    p = path.at(part, u, row.offset),
  ) => {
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

  /**
   * Fills a bend with the outermost pieces square to the joints, so the deck
   * meets the neighbouring pieces with a straight edge.
   */
  const fillSquared = (row: SourceRow, part: PathPart): boolean => {
    const atStart = part === path.parts[0];
    const atEnd = part === path.parts[path.parts.length - 1];
    const outer = offsetRadius(part, row.offset) + row.across / 2;
    const covered = Math.asin(Math.min(1, row.along / outer));
    const total = Math.abs(part.angle);
    const from = atStart ? covered : 0;
    const to = total - (atEnd ? covered : 0);
    if ((!atStart && !atEnd) || to < from) return false;

    const placeEnd = (u: 0 | 1) => {
      const end = path.at(part, u, row.offset);
      const inward = (u === 0 ? row.along : -row.along) / 2;
      const middle = path.at(
        part,
        Math.abs(u - covered / 2 / total),
        row.offset,
      );
      place(row, part, u, 0, {
        ...middle,
        x: end.x + inward * Math.cos(end.heading),
        y: end.y + inward * Math.sin(end.heading),
        heading: end.heading,
      });
    };

    if (atStart) placeEnd(0);
    const step = 2 * Math.atan(row.along / 2 / outer);
    const stretch = Math.hypot(1, path.maxGrade);
    const count = Math.ceil(((to - from) * stretch) / step - 0.001);
    for (let i = 0; i < count; i++) {
      const angle = from + ((i + 0.5) / count) * (to - from);
      place(row, part, angle / total, 1 + (i % 2));
    }
    if (atEnd) placeEnd(1);
    return true;
  };

  const fillPart = (row: SourceRow, part: PathPart) => {
    if (part.angle !== 0 && squareEnds && fillSquared(row, part)) return;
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
    // Overlapping pieces would stick out past the joints at the path's ends.
    const inset = (atEdge: boolean) =>
      wide && part.angle === 0 && atEdge && row.along <= part.length
        ? Math.max(0.5 / count, row.along / 2 / part.length)
        : 0.5 / count;
    const first = inset(part === path.parts[0]);
    const last = 1 - inset(part === path.parts[path.parts.length - 1]);
    for (let i = 0; i < count; i++) {
      // Coplanar overlaps flicker in game, so neighbours differ by 1 cm.
      const lower = wide && overlaps ? 1 + (i % 2) : 0;
      const u = count === 1 ? 0.5 : first + (i / (count - 1)) * (last - first);
      place(row, part, u, lower);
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

  const sourceDesigner = source.header.designerDimension;
  const cells = spec.designer && (spec.designer * 100) / GRID_CM;
  const designer = cells
    ? { x: cells, y: cells, z: cells }
    : { ...sourceDesigner };
  // Keeps the start as far from the designer's edge as in the source.
  const originX =
    design.origin.x + ((sourceDesigner.x - designer.x) * GRID_CM) / 2;
  align(
    objects,
    { x: originX, y: design.origin.y },
    Math.min(0, path.rise),
    designer,
  );

  const blueprint: BlueprintData = {
    ...structuredClone({ ...source, objects: [] }),
    name,
    objects: [...objects, ...connections],
  };
  blueprint.config.description = describe(spec, source.name);
  blueprint.header.designerDimension = designer;
  blueprint.header.itemCosts = scaleCosts(source, objects);

  const { x, y } = designer;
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
  if (spec.designer !== undefined && !DESIGNER_SIZES.includes(spec.designer)) {
    throw new Error('Designer size must be 32, 40 or 48 m');
  }
  if (!Number.isFinite(spec.rise ?? 0))
    throw new Error('Rise must be a number');
}

/**
 * Starts where the source starts, or centers on its 8 m grid if that won't fit.
 * The game seems to snap by the middle, so curves need a sideways nudge anyway.
 */
function align(
  objects: BlueprintObject[],
  origin: { x: number; y: number },
  lowest: number,
  designer: { x: number; y: number },
) {
  const b = boundsOf(objects);
  const limitX = (designer.x * GRID_CM) / 2 + 1;
  const limitY = (designer.y * GRID_CM) / 2 + 1;
  const fits =
    b.minX + origin.x >= -limitX &&
    b.maxX + origin.x <= limitX &&
    b.minY + origin.y >= -limitY &&
    b.maxY + origin.y <= limitY;
  const shift = (middle: number, base: number) =>
    base - Math.round((middle + base) / GRID_CM) * GRID_CM;
  const dx = fits ? origin.x : shift((b.minX + b.maxX) / 2, origin.x);
  const dy = fits ? origin.y : shift((b.minY + b.maxY) / 2, origin.y);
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
