import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { parseBlueprint, writeBlueprint } from './files';
import { generateBlueprint } from './generateBlueprint';
import { multiply, rotate, yawQuat } from './math';
import { classOf, isTrack } from './pieces';
import type { BlueprintData, BlueprintSpec } from './types';

function fixture(name: string): BlueprintData {
  const read = (ext: string) =>
    fs.readFileSync(path.join(import.meta.dirname, 'fixtures', name + ext));
  return parseBlueprint(name, { sbp: read('.sbp'), sbpcfg: read('.sbpcfg') });
}

/** Generates, then reads back what the game would read. */
function build(spec: BlueprintSpec, source = fixture('double-track')) {
  const { blueprint, warnings } = generateBlueprint(source, 'Test', spec);
  return {
    result: parseBlueprint('Test', writeBlueprint(blueprint)),
    warnings,
  };
}

function trackEnds(b: BlueprintData) {
  return b.objects.filter(isTrack).map(o => {
    const t = o.transform!.translation;
    const knots = o.properties.mSplineData.values.map((v: any) => v.properties);
    const point = (k: any) => ({
      x: t.x + k.Location.value.x,
      y: t.y + k.Location.value.y,
      z: t.z + k.Location.value.z,
    });
    return {
      name: o.instanceName,
      start: point(knots[0]),
      end: point(knots[knots.length - 1]),
      startTangent: knots[0].LeaveTangent.value,
      endTangent: knots[knots.length - 1].ArriveTangent.value,
    };
  });
}

function placements(b: BlueprintData) {
  return b.objects
    .filter(o => o.transform)
    .map(o => {
      const t = o.transform!.translation;
      const facing = rotate(o.transform!.rotation, { x: 100, y: 0, z: 0 });
      const numbers = [t.x, t.y, t.z, facing.x, facing.y];
      return [classOf(o), ...numbers.map(n => Math.round(n) + 0)].join(' ');
    })
    .sort();
}

const deck = (b: BlueprintData) =>
  placements(b).filter(p => !p.startsWith('Build_RailroadTrack_C'));

describe('generateBlueprint', () => {
  test('reproduces the 90 degree curve that was confirmed in game', () => {
    const expected = fixture('curve-90');

    const { result } = build({ segments: [{ angle: -90, radius: 28 }] });

    expect(placements(result)).toEqual(placements(expected));
    expect(result.header.itemCosts).toEqual(expected.header.itemCosts);
  });

  test('reproduces the source when the path is as long as the source', () => {
    const source = fixture('double-track');

    const { result, warnings } = build({ segments: [{ length: 40 }] }, source);

    expect(deck(result)).toEqual(deck(source));
    expect(result.header.itemCosts).toEqual(source.header.itemCosts);
    expect(warnings).toEqual([]);
  });

  test('joins track pieces end to end with matching directions', () => {
    const { result } = build({
      segments: [
        { length: 24 },
        { angle: 60, radius: 40 },
        { angle: -120, radius: 40 },
      ],
      rise: 6,
    });

    const byName = new Map(result.objects.map(o => [o.instanceName, o]));
    const ends = new Map(trackEnds(result).map(e => [e.name, e]));
    const unit = (v: any) => {
      const n = Math.hypot(v.x, v.y, v.z);
      return [v.x / n, v.y / n, v.z / n];
    };
    let joints = 0;
    for (const o of result.objects) {
      for (const ref of o.properties.mConnectedComponents?.values ?? []) {
        const other = byName.get(ref.pathName)!;
        expect(other.properties.mConnectedComponents.values[0].pathName).toBe(
          o.instanceName,
        );
        if (!o.instanceName.endsWith('TrackConnection1')) continue;
        joints++;
        const a = ends.get(o.parentEntityName)!;
        const b = ends.get(other.parentEntityName)!;
        for (const axis of ['x', 'y', 'z'] as const) {
          expect(a.end[axis]).toBeCloseTo(b.start[axis], 1);
        }
        unit(a.endTangent).forEach((v, i) => {
          expect(v).toBeCloseTo(unit(b.startTangent)[i], 2);
        });
      }
    }
    // One straight and 2 + 3 arcs make 5 joints on each of the 2 tracks.
    expect(joints).toBe(10);
  });

  test('climbs by the requested rise and starts and ends level', () => {
    const { result } = build({ segments: [{ length: 80 }], rise: 8 });

    for (const e of trackEnds(result)) {
      expect(e.end.z - e.start.z).toBeCloseTo(800, 1);
      expect(e.startTangent.z).toBeCloseTo(0, 5);
      expect(e.endTangent.z).toBeCloseTo(0, 5);
    }
  });

  test('climbs evenly between the eased ends of a spiral', () => {
    const { result } = build(
      {
        segments: [
          { length: 28 },
          { angle: 360, radius: 20 },
          { angle: 360, radius: 20 },
          { length: 28 },
        ],
        rise: 24,
        ease: 56,
      },
      fixture('narrow-track'),
    );

    // Per track: a straight, 8 arcs for each turn, a straight.
    const track = trackEnds(result).slice(0, 18);
    expect(track[0].startTangent.z).toBeCloseTo(0, 5);
    expect(track[17].endTangent.z).toBeCloseTo(0, 5);
    expect(track[17].end.z - track[0].start.z).toBeCloseTo(2400, 1);
    for (let i = 1; i <= 9; i++) {
      const headroom = track[i + 7].end.z - track[i].start.z;
      expect(headroom).toBeGreaterThan(1100);
      expect(headroom).toBeLessThan(1201);
    }
  });

  test.each([
    0,
    -5,
    60,
    Number.NaN,
  ])('rejects easing over %d m of an 80 m path', ease => {
    expect(() => build({ segments: [{ length: 80 }], rise: 8, ease })).toThrow(
      /Ease/,
    );
  });

  test('keeps the outer platforms of a straight run inside the joints', () => {
    const { result } = build(
      {
        segments: [{ length: 28 }, { angle: 360, radius: 20 }, { length: 28 }],
      },
      fixture('narrow-track'),
    );

    const platforms = result.objects.filter(o => o.transform && !isTrack(o));
    const xs = platforms.map(o => o.transform!.translation.x);
    const ends = trackEnds(result).flatMap(e => [e.start.x, e.end.x]);
    expect(Math.min(...xs) - 400).toBeCloseTo(Math.min(...ends), 0);
    expect(Math.max(...xs) + 400).toBeCloseTo(Math.max(...ends), 0);
  });

  test('tilts deck pieces uphill in the middle of a slope', () => {
    const { result } = build({ segments: [{ length: 80 }], rise: 8 });

    const middle = result.objects.filter(
      o =>
        classOf(o) === 'Build_QuarterPipeMiddle_Concrete_8x1_C' &&
        Math.abs(o.transform!.translation.x) < 1000,
    );
    expect(middle.length).toBeGreaterThan(0);
    for (const o of middle) {
      // The source turns this piece 90 degrees, so its -y axis faces travel.
      const along = rotate(o.transform!.rotation, { x: 0, y: -1, z: 0 });
      expect(along.x).toBeGreaterThan(0.9);
      expect(along.z).toBeGreaterThan(0.05);
    }
  });

  test('keeps a downhill design at or above the source height', () => {
    const { result } = build({ segments: [{ length: 80 }], rise: -8 });

    const [track] = trackEnds(result);
    expect(track.start.z).toBeCloseTo(1200, 1);
    expect(track.end.z).toBeCloseTo(400, 1);
  });

  test('turns right for positive angles', () => {
    const { result } = build({ segments: [{ angle: 90, radius: 28 }] });

    const { startTangent: a, endTangent: b } = trackEnds(result)[0];
    // Game y points south, so a right turn has a positive cross product.
    expect(a.x * b.y - a.y * b.x).toBeGreaterThan(0);
  });

  test('gives every object a unique name', () => {
    const { result } = build({ segments: [{ angle: 180, radius: 40 }] });

    const names = result.objects.map(o => o.instanceName);
    expect(new Set(names).size).toBe(names.length);
  });

  test('handles a design that runs along the other axis', () => {
    const source = fixture('double-track');
    for (const { transform } of source.objects) {
      if (!transform) continue;
      const { x, y, z } = transform.translation;
      transform.translation = { x: -y, y: x, z };
      transform.rotation = multiply(yawQuat(Math.PI / 2), transform.rotation);
    }

    const { result } = build(
      { segments: [{ angle: -90, radius: 28 }] },
      source,
    );

    expect(placements(result)).toEqual(placements(fixture('curve-90')));
  });

  test('repeats spaced-out pieces instead of filling the path with them', () => {
    const source = fixture('double-track');
    const frame = 'Build_Ramp_Frame_Inverted_01_C';
    let kept = 0;
    source.objects = source.objects.filter(
      o => classOf(o) !== frame || kept++ === 0,
    );

    const { result } = build({ segments: [{ length: 120 }] }, source);

    expect(result.objects.filter(o => classOf(o) === frame)).toHaveLength(3);
  });

  test.each([
    30, -30,
  ])('starts a %i degree curve with the same platform as the source', angle => {
    const source = fixture('narrow-track');
    const start = deck(source).filter(p => p.includes(' -1600 0 '));

    const { result } = build({ segments: [{ angle, radius: 72 }] }, source);

    expect(start).toHaveLength(1);
    expect(deck(result)).toContain(start[0]);
    const first = result.objects[0].transform!.translation;
    expect([first.x, first.y].map(Math.round)).toEqual([-1600, 0]);
  });

  test.each([
    30, -30,
  ])('ends a %i degree curve with a platform square to the joint', angle => {
    const { result } = build(
      { segments: [{ angle, radius: 72 }] },
      fixture('narrow-track'),
    );

    const platforms = result.objects.filter(o => o.transform && !isTrack(o));
    const last = platforms[platforms.length - 1].transform!;
    // The source platforms face backwards.
    const forward = rotate(last.rotation, { x: -1, y: 0, z: 0 });
    const ends = trackEnds(result).map(e => e.end);
    const joint = {
      x: (ends[0].x + ends[1].x) / 2,
      y: (ends[0].y + ends[1].y) / 2,
    };
    const turn = (angle * Math.PI) / 180;
    expect(forward.x).toBeCloseTo(Math.cos(turn), 4);
    expect(forward.y).toBeCloseTo(Math.sin(turn), 4);
    expect(last.translation.x + 400 * forward.x).toBeCloseTo(joint.x, 0);
    expect(last.translation.y + 400 * forward.y).toBeCloseTo(joint.y, 0);
  });

  test.each([
    30, -30,
  ])('fills a 48 m designer with a %i degree curve from a 40 m source', angle => {
    const { result, warnings } = build(
      { segments: [{ angle, radius: 92 }], designer: 48 },
      fixture('narrow-track'),
    );

    expect(warnings).toEqual([]);
    expect(result.header.designerDimension).toEqual({ x: 6, y: 6, z: 6 });
    const xs = trackEnds(result).flatMap(e => [e.start.x, e.end.x]);
    expect(Math.min(...xs)).toBeCloseTo(-2400, 0);
    expect(Math.max(...xs)).toBeCloseTo(2400, 0);
    const first = result.objects[0].transform!.translation;
    expect([first.x, first.y].map(Math.round)).toEqual([-2000, 0]);
  });

  test('rejects a designer size the game does not have', () => {
    expect(() => build({ segments: [{ length: 40 }], designer: 44 })).toThrow(
      /32, 40 or 48/,
    );
  });

  test('rejects a source that already bends', () => {
    expect(() =>
      build({ segments: [{ length: 40 }] }, fixture('roundabout')),
    ).toThrow(/already bends/);
  });

  test('rejects a radius smaller than half the width', () => {
    expect(() => build({ segments: [{ angle: 90, radius: 8 }] })).toThrow(
      /Radius must be larger/,
    );
  });

  test('warns when track bends too tightly or outgrows the designer', () => {
    const { warnings } = build({ segments: [{ angle: 180, radius: 20 }] });

    expect(warnings.join()).toMatch(/tighter than 16 m/);
    expect(warnings.join()).toMatch(/Larger than the 40 m designer/);
  });
});
