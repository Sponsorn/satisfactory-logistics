import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { parseBlueprint, writeBlueprint } from './files';
import { generateSpiral, type SpiralSection } from './generateSpiral';
import { boundsOf } from './geometry';
import { classOf, isTrack } from './pieces';
import type { BlueprintData } from './types';

function fixture(name: string): BlueprintData {
  const read = (ext: string) =>
    fs.readFileSync(path.join(import.meta.dirname, 'fixtures', name + ext));
  return parseBlueprint(name, { sbp: read('.sbp'), sbpcfg: read('.sbpcfg') });
}

/** Generates, then reads back what the game would read. */
function build(section: SpiralSection, turn: 'left' | 'right') {
  const { blueprint } = generateSpiral(
    fixture('narrow-track'),
    'Test',
    section,
    turn,
  );
  return parseBlueprint('Test', writeBlueprint(blueprint));
}

const PILLAR = 'Build_QuarterPipeMiddleOutCorner_Asphalt_4x4_C';
const SUPPORT = 'Build_QuarterPipeMiddle_Concrete_8x1_C';

const entities = (b: BlueprintData) => b.objects.filter(o => o.transform);

/** Both rails of a section, from its first to its last point. */
function rails(b: BlueprintData, lift = 0) {
  const tracks = b.objects.filter(isTrack);
  const half = tracks.length / 2;
  const point = (o: (typeof tracks)[0], k: 0 | 1) => {
    const t = o.transform!.translation;
    const knot = o.properties.mSplineData.values[k].properties;
    const { x, y, z } = knot.Location.value;
    const d = knot.LeaveTangent.value;
    const n = Math.hypot(d.x, d.y, d.z);
    return [t.x + x, t.y + y, t.z + z + lift, d.x / n, d.y / n, d.z / n];
  };
  return [0, half].map(i => ({
    start: point(tracks[i], 0),
    end: point(tracks[i + half - 1], 1),
  }));
}

/** Top of the pillar, where the next section stands. */
const pillarTop = (b: BlueprintData) =>
  Math.max(
    ...entities(b)
      .filter(o => classOf(o) === PILLAR)
      .map(o => o.transform!.translation.z + 200),
  );

describe.each(['left', 'right'] as const)('generateSpiral to the %s', turn => {
  const bottom = build('bottom', turn);
  const middle = build('middle', turn);
  const top = build('top', turn);

  test('meets the next section when stacked on its pillar', () => {
    const stack = [bottom, middle, middle, top];

    let lift = 0;
    for (const [i, section] of stack.slice(0, -1).entries()) {
      const above = lift + pillarTop(section);
      const ends = rails(section, lift);
      const starts = rails(stack[i + 1], above);
      ends.forEach(({ end }, r) => {
        end.slice(0, 3).forEach((v, k) => {
          expect(v).toBeCloseTo(starts[r].start[k], 0);
        });
        end.slice(3).forEach((v, k) => {
          expect(v).toBeCloseTo(starts[r].start[k + 3], 3);
        });
      });
      lift = above;
    }
    const rise = rails(top, lift)[0].end[2] - rails(bottom)[0].start[2];
    expect(rise).toBeCloseTo(3200 + 2 * 2000, 0);
  });

  test('leaves room for a locomotive with its pantograph under every support', () => {
    const lifts = [0, pillarTop(bottom)];
    lifts.push(lifts[1] + pillarTop(middle));
    const stack = [bottom, middle, top].map((section, i) => ({
      section,
      lift: lifts[i],
    }));
    const supports = stack.flatMap(({ section, lift }) =>
      entities(section)
        .filter(o => classOf(o) === SUPPORT)
        .map(o => ({ ...o.transform!.translation, lift })),
    );
    const points = stack.flatMap(({ section, lift }) =>
      rails(section, lift).flatMap(r => [r.start, r.end]),
    );

    // The joints are where the turns are closest together.
    const gaps = points.flatMap(([x, y, z]) =>
      supports
        .filter(s => Math.hypot(s.x - x, s.y - y) < 100)
        .map(s => s.z + s.lift - 75 - z)
        .filter(gap => gap > 0),
    );
    expect(gaps.length).toBeGreaterThan(0);
    expect(Math.min(...gaps)).toBeGreaterThan(1400);
  });

  test('fits under a placed section in whole 1 m nudges', () => {
    // The game counts 1 m of clearance above a rail.
    for (const section of [bottom, middle]) {
      const above = rails(section)[0].end[2] + 100 - pillarTop(section);
      expect(Math.abs(above - 300)).toBeLessThan(1);
    }
  });

  test('meets a straight track in whole 1 m nudges', () => {
    const straight = rails(fixture('narrow-track'))[0].start[2];

    for (const z of [rails(bottom)[0].start[2], rails(top)[0].end[2]]) {
      const nudges = (z - straight) / 100;
      expect(nudges).toBeCloseTo(Math.round(nudges), 2);
    }
  });

  test('has a round pillar from end to end', () => {
    for (const section of [bottom, middle, top]) {
      const others = entities(section).filter(
        o => !isTrack(o) && !o.properties.mLength && classOf(o) !== SUPPORT,
      );
      expect(new Set(others.map(classOf))).toEqual(new Set([PILLAR]));
      expect(others).toHaveLength(pillarTop(section) / 100);
    }
  });

  test('carries the track on supports instead of a floor', () => {
    const classes = entities(middle).map(classOf);
    expect(classes).not.toContain('Build_Flat_Frame_01_C');
    expect(classes.filter(c => c === SUPPORT)).toHaveLength(16);
  });

  test('is level where trains enter and leave', () => {
    for (const { start } of rails(bottom)) expect(start[5]).toBeCloseTo(0, 5);
    for (const { end } of rails(top)) expect(end[5]).toBeCloseTo(0, 5);
  });

  test.each([
    ['middle', middle],
    ['top', top],
  ])('centers the %s section on its pillar', (_, section) => {
    const b = boundsOf(entities(section));

    expect(b.minX + b.maxX).toBeCloseTo(0, 0);
    expect(b.minY + b.maxY).toBeCloseTo(0, 0);
  });

  test('attaches every beam to the pillar of its section', () => {
    for (const section of [bottom, middle, top]) {
      const beams = entities(section).filter(o => o.properties.mLength);
      expect(beams.length).toBeGreaterThan(5);
      for (const o of beams) {
        const { z } = o.transform!.translation;
        expect(z).toBeGreaterThanOrEqual(50);
        expect(z).toBeLessThanOrEqual(pillarTop(section) - 50);
      }
    }
  });

  test('lists the recipe and cost of the added pieces', () => {
    const listed = (
      middle.header.recipeReferences as { pathName: string }[]
    ).map(r => r.pathName);
    for (const o of entities(middle)) {
      expect(listed).toContain(o.properties.mBuiltWithRecipe.value.pathName);
    }
    const ids = middle.header.itemCosts.map(([ref]) => ref.pathName);
    expect(ids.join()).toMatch(/Desc_Cement_C/);
  });
});

test('rejects tracks too far apart for the supports', () => {
  expect(() =>
    generateSpiral(fixture('double-track'), 'Test', 'middle', 'left'),
  ).toThrow(/10 m apart/);
});
