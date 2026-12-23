import { describe, expect, it } from 'vitest';
import type { ParsedInfrastructure } from '@/recipes/savegame/ParseSavegameMessages';
import landMask from './landMask.json';
import {
  createLandGrid,
  findRadarTowers,
  measureLandCoverage,
  RADAR_RANGE_CM,
  suggestRadarTowers,
} from './radarCoverage';

const CELL_CM = 5_000;
const origin = { originX: 0, originY: 0, cellCm: CELL_CM };

/** Land squares of 10x10 cells (500 m), far enough apart to need a tower each. */
function gridWithIslands(...columns: number[]) {
  const row = Array.from({ length: 200 }, (_, col) =>
    columns.some(start => col >= start && col < start + 10) ? '#' : '.',
  ).join('');
  return createLandGrid(
    Array.from({ length: 10 }, () => row),
    origin,
  );
}

const distance = (a: { x: number; y: number }, b: { x: number; y: number }) =>
  Math.hypot(a.x - b.x, a.y - b.y);

describe('findRadarTowers', () => {
  it('returns only the positions of radar towers', () => {
    // Arrange
    const infrastructure = {
      buildings: {
        count: 2,
        typePaths: ['Build_SmelterMk1_C', 'Build_RadarTower_C'],
        positionsXY: new Float32Array([1, 2, -57_990, -180_160]),
      },
    } as unknown as ParsedInfrastructure;

    // Act
    const towers = findRadarTowers(infrastructure);

    // Assert
    expect(towers).toEqual([{ x: -57_990, y: -180_160 }]);
  });

  it('returns nothing when no save is loaded', () => {
    expect(findRadarTowers(null)).toEqual([]);
  });
});

describe('measureLandCoverage', () => {
  it('counts land inside the range and ignores land beyond it', () => {
    // Arrange
    const grid = gridWithIslands(0, 100);

    // Act
    const covered = measureLandCoverage(grid, [{ x: 25_000, y: 25_000 }]);

    // Assert
    expect(covered).toBe(0.5);
  });

  it('counts land under overlapping towers once', () => {
    const grid = gridWithIslands(0, 100);
    const tower = { x: 25_000, y: 25_000 };
    expect(measureLandCoverage(grid, [tower, tower])).toBe(0.5);
  });

  it('reaches 1 km and no further', () => {
    // Arrange
    const grid = createLandGrid([`#${'.'.repeat(49)}`], origin);
    const cellCenter = CELL_CM / 2;

    // Act
    const inside = measureLandCoverage(grid, [
      { x: cellCenter + RADAR_RANGE_CM, y: cellCenter },
    ]);
    const outside = measureLandCoverage(grid, [
      { x: cellCenter + RADAR_RANGE_CM + 1, y: cellCenter },
    ]);

    // Assert
    expect(RADAR_RANGE_CM).toBe(100_000);
    expect(inside).toBe(1);
    expect(outside).toBe(0);
  });
});

describe('suggestRadarTowers', () => {
  it('leaves land alone that a built tower already covers', () => {
    // Arrange
    const grid = gridWithIslands(0, 100);
    const built = { x: 25_000, y: 25_000 };

    // Act
    const suggestions = suggestRadarTowers(grid, [built], 5);

    // Assert
    expect(suggestions).toHaveLength(1);
    expect(suggestions[0].x).toBeGreaterThan(500_000);
    expect(suggestions[0].totalCoverage).toBe(1);
  });

  it('numbers the tower that adds the most land first', () => {
    // Arrange: a 10-column island and a 20-column one.
    const grid = gridWithIslands(0, 100, 110);

    // Act
    const [first, second] = suggestRadarTowers(grid, [], 2);

    // Assert
    expect(first.x).toBeGreaterThan(500_000);
    expect(first.addedAreaKm2).toBeCloseTo(0.5);
    expect(second.addedAreaKm2).toBeCloseTo(0.25);
  });

  it('places every tower on land', () => {
    const grid = createLandGrid(landMask.rows, origin);
    for (const { x, y } of suggestRadarTowers(grid, [], 14)) {
      const row = landMask.rows[Math.floor(y / CELL_CM)];
      expect(row[Math.floor(x / CELL_CM)]).toBe('#');
    }
  });

  it('covers nearly all of the real map with 15 towers', () => {
    // Arrange
    const grid = createLandGrid(landMask.rows, origin);

    // Act
    const suggestions = suggestRadarTowers(grid, [], 15);

    // Assert
    expect(measureLandCoverage(grid, suggestions)).toBeGreaterThan(0.98);
    expect(suggestions[14].totalCoverage).toBeCloseTo(
      measureLandCoverage(grid, suggestions),
    );
    for (const a of suggestions)
      for (const b of suggestions)
        if (a !== b) expect(distance(a, b)).toBeGreaterThan(50_000);
  });

  it('suggests nothing when there is no land', () => {
    expect(suggestRadarTowers(createLandGrid(['...'], origin), [], 3)).toEqual(
      [],
    );
  });
});
