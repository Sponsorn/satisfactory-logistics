import type { SourceTrack } from './analyzeSource';
import { TRACK_MESH_CM } from './costs';
import { type BlueprintPath, offsetRadius, type PathPart } from './path';
import type { BlueprintObject } from './types';

export const LEVEL = 'Persistent_Level';
const MAX_ARC = Math.PI / 4;
const MAX_LENGTH_CM = 10000;
const MIN_RADIUS_CM = 1600;

/** Lays one track along the path as connected pieces. */
export function layTrack(
  track: SourceTrack,
  path: BlueprintPath,
  instanceName: (o: BlueprintObject) => string,
): {
  pieces: BlueprintObject[];
  connections: BlueprintObject[];
  tight: boolean;
  short: boolean;
} {
  const pieces: BlueprintObject[] = [];
  let tight = false;
  let short = false;
  for (const part of path.parts) {
    const radius = offsetRadius(part, track.offset);
    const length =
      part.angle === 0 ? part.length : Math.abs(part.angle) * radius;
    const needed =
      part.angle === 0
        ? length / MAX_LENGTH_CM
        : Math.abs(part.angle) / MAX_ARC;
    const count = Math.max(1, Math.ceil(needed - 1e-6));
    tight ||= part.angle !== 0 && radius < MIN_RADIUS_CM;
    short ||= length / count < TRACK_MESH_CM;
    for (let i = 0; i < count; i++) {
      const piece = trackPiece(track, path, part, i / count, (i + 1) / count);
      piece.instanceName = instanceName(piece);
      piece.components = [1, 0].map(end => ({
        levelName: LEVEL,
        pathName: `${piece.instanceName}.TrackConnection${end}`,
      }));
      pieces.push(piece);
    }
  }
  const connections = pieces.flatMap((piece, i) =>
    [0, 1].map(end => {
      const neighbour = pieces[i + (end ? 1 : -1)];
      return trackConnection(
        piece,
        end,
        neighbour && `${neighbour.instanceName}.TrackConnection${1 - end}`,
      );
    }),
  );
  return { pieces, connections, tight, short };
}

function trackPiece(
  track: SourceTrack,
  path: BlueprintPath,
  part: PathPart,
  from: number,
  to: number,
): BlueprintObject {
  const o = structuredClone(track.template);
  const a = path.at(part, from, track.offset);
  const b = path.at(part, to, track.offset);
  const length = part.length * (to - from);
  const sweep = Math.abs(part.angle) * (to - from);
  // Tangent length that makes the game's cubic spline follow the arc.
  const tangent =
    part.angle === 0
      ? length
      : 4 * Math.tan(sweep / 4) * offsetRadius(part, track.offset);
  const tangentRun = length * (offsetLength(part, track.offset) / part.length);
  o.transform = {
    rotation: { x: 0, y: 0, z: 0, w: 1 },
    translation: { x: a.x, y: a.y, z: track.z + a.z },
    scale3d: { x: 1, y: 1, z: 1 },
  };
  const spline = o.properties.mSplineData;
  const template = spline.values[0];
  spline.values = [a, b].map((p, i) => {
    const knot = structuredClone(template);
    const direction = {
      x: tangent * Math.cos(p.heading),
      y: tangent * Math.sin(p.heading),
      z: gradeAtKnot(path, part, i ? to : from, track.offset) * tangentRun,
    };
    knot.properties.Location.value = {
      x: p.x - a.x,
      y: p.y - a.y,
      z: p.z - a.z,
    };
    knot.properties.ArriveTangent.value = { ...direction };
    knot.properties.LeaveTangent.value = { ...direction };
    return knot;
  });
  return o;
}

const offsetLength = (part: PathPart, offset: number): number =>
  part.angle === 0
    ? part.length
    : Math.abs(part.angle) * offsetRadius(part, offset);

/**
 * Climb per cm of this track. Inner tracks are shorter, so they climb faster;
 * where two parts meet, both use the average to avoid a kink in the rail.
 */
function gradeAtKnot(
  path: BlueprintPath,
  part: PathPart,
  u: number,
  offset: number,
): number {
  const index = path.parts.indexOf(part);
  const neighbour =
    u === 0 ? path.parts[index - 1] : u === 1 ? path.parts[index + 1] : part;
  const ratio = (p: PathPart) => p.length / offsetLength(p, offset);
  return (
    (path.gradeAt(part.start + u * part.length) *
      (ratio(part) + ratio(neighbour ?? part))) /
    2
  );
}

function trackConnection(
  track: BlueprintObject,
  end: number,
  neighbour: string | undefined,
): BlueprintObject {
  const tag = (name: string, children: unknown[] = []) => ({ name, children });
  return {
    typePath: '/Script/FactoryGame.FGRailroadTrackConnectionComponent',
    rootObject: LEVEL,
    instanceName: `${track.instanceName}.TrackConnection${end}`,
    flags: 262152,
    properties: neighbour
      ? {
          mConnectedComponents: {
            type: 'ArrayProperty',
            name: 'mConnectedComponents',
            propertyTagType: tag('ArrayProperty', [tag('ObjectProperty')]),
            values: [{ levelName: LEVEL, pathName: neighbour }],
          },
        }
      : {},
    specialProperties: { type: 'EmptySpecialProperties' },
    trailingData: [0, 0, 0, 0],
    saveCustomVersion: 0,
    shouldMigrateObjectRefsToPersistent: false,
    parentEntityName: track.instanceName,
    type: 'SaveComponent',
  };
}
