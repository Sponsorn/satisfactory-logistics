import type { Quat, Vec3 } from './types';

export const rad = (degrees: number) => (degrees * Math.PI) / 180;

export const yawQuat = (a: number): Quat => ({
  x: 0,
  y: 0,
  z: Math.sin(a / 2),
  w: Math.cos(a / 2),
});

/** Tilts the travel direction (+x) up by `a`. */
export const pitchQuat = (a: number): Quat => ({
  x: 0,
  y: Math.sin(-a / 2),
  z: 0,
  w: Math.cos(a / 2),
});

export const multiply = (a: Quat, b: Quat): Quat => ({
  x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
  y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
  z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
  w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
});

export function rotate(q: Quat, v: Vec3): Vec3 {
  const p = multiply(multiply(q, { ...v, w: 0 }), {
    x: -q.x,
    y: -q.y,
    z: -q.z,
    w: q.w,
  });
  return { x: p.x, y: p.y, z: p.z };
}
