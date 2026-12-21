import { rad } from './math';
import type { BlueprintSpec } from './types';

/** One straight or arc, in cm and radians. */
export interface PathPart {
  start: number;
  length: number;
  x: number;
  y: number;
  heading: number;
  /** Zero for straights. Positive turns right. */
  angle: number;
  radius: number;
}

export interface PathPoint {
  x: number;
  y: number;
  z: number;
  heading: number;
  pitch: number;
}

export class BlueprintPath {
  readonly parts: PathPart[] = [];
  readonly length: number;
  readonly rise: number;
  private readonly even: boolean;
  private readonly easeIn: number;
  private readonly easeOut: number;

  constructor(spec: BlueprintSpec) {
    this.rise = (spec.rise ?? 0) * 100;
    this.even = spec.ease !== undefined;
    const ease = (spec.ease ?? 0) * 100;
    const level = spec.level ?? 'both';
    this.easeIn = level === 'both' || level === 'start' ? ease : 0;
    this.easeOut = level === 'both' || level === 'end' ? ease : 0;
    let x = 0;
    let y = 0;
    let heading = 0;
    let start = 0;
    for (const segment of spec.segments) {
      const arc = 'angle' in segment;
      const angle = arc ? rad(segment.angle) : 0;
      const radius = arc ? segment.radius * 100 : 0;
      const length = arc ? Math.abs(angle) * radius : segment.length * 100;
      const part = { start, length, x, y, heading, angle, radius };
      this.parts.push(part);
      [x, y] = offsetPoint(part, 1, 0);
      heading += angle;
      start += length;
    }
    this.length = start;
  }

  /** Slope between the eased ends, when the climb is even. */
  private get steepest(): number {
    return this.rise / (this.length - (this.easeIn + this.easeOut) / 2);
  }

  /** Height gained per cm. Level at both ends unless the spec says otherwise. */
  gradeAt(s: number): number {
    if (this.even) {
      const toStart = this.easeIn ? s / this.easeIn : 1;
      const toEnd = this.easeOut ? (this.length - s) / this.easeOut : 1;
      return this.steepest * Math.min(1, toStart, toEnd);
    }
    const u = s / this.length;
    return (this.rise * 6 * u * (1 - u)) / this.length;
  }

  heightAt(s: number): number {
    if (this.even) {
      if (s < this.easeIn) return (this.steepest * s * s) / (2 * this.easeIn);
      const left = this.length - s;
      if (left < this.easeOut) {
        return this.rise - (this.steepest * left * left) / (2 * this.easeOut);
      }
      return this.steepest * (s - this.easeIn / 2);
    }
    const u = s / this.length;
    return this.rise * u * u * (3 - 2 * u);
  }

  get maxGrade(): number {
    return Math.abs(this.even ? this.steepest : this.gradeAt(this.length / 2));
  }

  /** The point `offset` cm right of the centerline, at fraction `u` of a part. */
  at(part: PathPart, u: number, offset: number): PathPoint {
    const s = part.start + u * part.length;
    const [x, y] = offsetPoint(part, u, offset);
    return {
      x,
      y,
      z: this.heightAt(s),
      heading: part.heading + u * part.angle,
      pitch: Math.atan(this.gradeAt(s)),
    };
  }

  locate(s: number): { part: PathPart; u: number } {
    const part =
      this.parts.find(p => s <= p.start + p.length) ??
      this.parts[this.parts.length - 1];
    return { part, u: (s - part.start) / part.length };
  }
}

/** Radius of the line `offset` cm right of the centerline. */
export const offsetRadius = (part: PathPart, offset: number) =>
  part.radius - Math.sign(part.angle) * offset;

function offsetPoint(
  part: PathPart,
  u: number,
  offset: number,
): [number, number] {
  const { x, y, heading, angle, radius, length } = part;
  if (angle === 0) {
    const d = u * length;
    return [
      x + d * Math.cos(heading) - offset * Math.sin(heading),
      y + d * Math.sin(heading) + offset * Math.cos(heading),
    ];
  }
  const turn = Math.sign(angle);
  const end = heading + u * angle;
  const r = turn * offsetRadius(part, offset);
  return [
    x - turn * radius * Math.sin(heading) + r * Math.sin(end),
    y + turn * radius * Math.cos(heading) - r * Math.cos(end),
  ];
}
