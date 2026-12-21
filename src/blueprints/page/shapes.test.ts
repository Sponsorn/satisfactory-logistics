import { describe, expect, test } from 'vitest';
import { BlueprintPath } from '../generator/path';
import { DEFAULT_SHAPE, suggestName, toSpec } from './shapes';

describe('blueprint shapes', () => {
  test('an S-bend shifts sideways by the requested distance and ends parallel', () => {
    const spec = toSpec({
      ...DEFAULT_SHAPE,
      kind: 's-bend',
      direction: 'right',
      shift: 16,
      radius: 40,
    });

    const path = new BlueprintPath(spec);
    const end = path.at(path.parts[1], 1, 0);

    expect(end.y).toBeCloseTo(1600, 3);
    expect(end.heading).toBeCloseTo(0, 6);
  });

  test('rejects an S-bend wider than two radii', () => {
    expect(() =>
      toSpec({ ...DEFAULT_SHAPE, kind: 's-bend', shift: 90, radius: 40 }),
    ).toThrow(/at most twice the radius/);
  });

  test('left curves use negative angles', () => {
    expect(toSpec(DEFAULT_SHAPE).segments).toEqual([
      { angle: -90, radius: 28 },
    ]);
  });

  test('names include the slope only when there is one', () => {
    expect(suggestName('Road', DEFAULT_SHAPE)).toBe('Road - Curve 90 Left R28');
    expect(suggestName('Road', { ...DEFAULT_SHAPE, rise: -4 })).toBe(
      'Road - Curve 90 Left R28 Down 4m',
    );
  });
});
