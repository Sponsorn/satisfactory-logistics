import type { BlueprintSpec } from '../generator/types';

export type ShapeKind = 'curve' | 'straight' | 's-bend';
export type TurnDirection = 'left' | 'right';

/** Lengths in meters, angles in degrees. */
export interface ShapeForm {
  kind: ShapeKind;
  direction: TurnDirection;
  angle: number;
  radius: number;
  length: number;
  /** Sideways distance an S-bend covers. */
  shift: number;
  rise: number;
}

export const DEFAULT_SHAPE: ShapeForm = {
  kind: 'curve',
  direction: 'left',
  angle: 90,
  radius: 28,
  length: 80,
  shift: 16,
  rise: 0,
};

export function toSpec(form: ShapeForm): BlueprintSpec {
  const sign = form.direction === 'right' ? 1 : -1;
  const { radius, rise } = form;
  if (form.kind === 'straight') {
    return { segments: [{ length: form.length }], rise };
  }
  if (form.kind === 'curve') {
    return { segments: [{ angle: sign * form.angle, radius }], rise };
  }
  if (form.shift <= 0 || form.shift > 2 * radius) {
    throw new Error(
      'Sideways shift must be above 0 and at most twice the radius',
    );
  }
  // Two equal arcs, each covering half of the shift.
  const angle =
    (sign * Math.acos(1 - form.shift / (2 * radius)) * 180) / Math.PI;
  return {
    segments: [
      { angle, radius },
      { angle: -angle, radius },
    ],
    rise,
  };
}

export function suggestName(source: string, form: ShapeForm): string {
  const side = form.direction === 'right' ? 'Right' : 'Left';
  const shape = {
    straight: `Straight ${form.length}m`,
    curve: `Curve ${form.angle} ${side} R${form.radius}`,
    's-bend': `S-bend ${form.shift}m ${side} R${form.radius}`,
  }[form.kind];
  const slope = form.rise
    ? ` ${form.rise > 0 ? 'Up' : 'Down'} ${Math.abs(form.rise)}m`
    : '';
  return `${source} - ${shape}${slope}`;
}
