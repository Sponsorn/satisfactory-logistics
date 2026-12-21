import { rotate } from './math';
import { classOf, footprintCorners, isTrack } from './pieces';
import type { BlueprintObject } from './types';

/** Points along a track's spline, in cm. */
export function trackLine(o: BlueprintObject, steps = 12): [number, number][] {
  const { translation: t, rotation } = o.transform!;
  const knots = o.properties.mSplineData.values.map((v: any) => v.properties);
  const points: [number, number][] = [];
  for (let k = 0; k + 1 < knots.length; k++) {
    const [p, q] = [knots[k], knots[k + 1]];
    for (let i = k === 0 ? 0 : 1; i <= steps; i++) {
      const u = i / steps;
      const at = (axis: 'x' | 'y') =>
        (2 * u ** 3 - 3 * u * u + 1) * p.Location.value[axis] +
        (u ** 3 - 2 * u * u + u) * p.LeaveTangent.value[axis] +
        (3 * u * u - 2 * u ** 3) * q.Location.value[axis] +
        (u ** 3 - u * u) * q.ArriveTangent.value[axis];
      const r = rotate(rotation, { x: at('x'), y: at('y'), z: 0 });
      points.push([t.x + r.x, t.y + r.y]);
    }
  }
  return points;
}

export function boundsOf(objects: BlueprintObject[]) {
  const b = { minX: 1e9, minY: 1e9, maxX: -1e9, maxY: -1e9 };
  const add = (x: number, y: number) => {
    b.minX = Math.min(b.minX, x);
    b.maxX = Math.max(b.maxX, x);
    b.minY = Math.min(b.minY, y);
    b.maxY = Math.max(b.maxY, y);
  };
  for (const o of objects) {
    if (!o.transform) continue;
    const { translation: t, rotation } = o.transform;
    if (isTrack(o)) {
      for (const [x, y] of trackLine(o)) add(x, y);
    } else {
      for (const [x, y] of footprintCorners(classOf(o), rotation)) {
        add(t.x + x, t.y + y);
      }
    }
  }
  return b;
}
