import type { ParsedInfrastructure } from '@/recipes/savegame/ParseSavegameMessages';

/**
 * `mRevealRadius` of `Build_RadarTower_C` in the game docs. Elevation has not
 * changed it since Update 6.
 */
export const RADAR_RANGE_CM = 100_000;

/** Refinement settles after a few passes; this only guards against cycling. */
const MAX_REFINEMENT_PASSES = 30;

export interface MapPoint {
  /** game cm */
  x: number;
  /** game cm */
  y: number;
}

export interface RadarSuggestion extends MapPoint {
  /** Land this tower reveals that no earlier tower does. */
  addedAreaKm2: number;
  /** Share of all land (0 to 1) covered once this tower is built. */
  totalCoverage: number;
}

export interface LandGrid {
  columns: number;
  rows: number;
  originX: number;
  originY: number;
  cellCm: number;
  /** 1 for land, row by row. */
  land: Uint8Array;
  landCells: number;
}

export function createLandGrid(
  rows: readonly string[],
  placement: { originX: number; originY: number; cellCm: number },
): LandGrid {
  const land = Uint8Array.from(rows.join(''), cell => (cell === '#' ? 1 : 0));
  return {
    ...placement,
    columns: rows[0]?.length ?? 0,
    rows: rows.length,
    land,
    landCells: land.reduce((sum, cell) => sum + cell, 0),
  };
}

export function findRadarTowers(
  infrastructure: ParsedInfrastructure | null,
): MapPoint[] {
  if (!infrastructure) return [];
  const { count, typePaths, positionsXY } = infrastructure.buildings;
  const towers: MapPoint[] = [];
  for (let i = 0; i < count; i++) {
    if (!typePaths[i].endsWith('Build_RadarTower_C')) continue;
    towers.push({ x: positionsXY[i * 2], y: positionsXY[i * 2 + 1] });
  }
  return towers;
}

/**
 * Visits the cells whose center is in range of `tower`, as one run of columns
 * per grid row (`end` is exclusive).
 */
function forEachRowInRange(
  grid: LandGrid,
  tower: MapPoint,
  visit: (row: number, start: number, end: number) => void,
): void {
  const { columns, rows, cellCm } = grid;
  const x = (tower.x - grid.originX) / cellCm - 0.5;
  const y = (tower.y - grid.originY) / cellCm - 0.5;
  const range = RADAR_RANGE_CM / cellCm;
  const firstRow = Math.max(0, Math.ceil(y - range));
  const lastRow = Math.min(rows - 1, Math.floor(y + range));
  for (let row = firstRow; row <= lastRow; row++) {
    const halfWidth = Math.sqrt(range ** 2 - (row - y) ** 2);
    const start = Math.max(0, Math.ceil(x - halfWidth));
    const end = Math.min(columns, Math.floor(x + halfWidth) + 1);
    if (start < end) visit(row, start, end);
  }
}

/** Adds `delta` to the number of towers covering each cell in range. */
function addTower(
  grid: LandGrid,
  coverCounts: Uint16Array,
  tower: MapPoint,
  delta: 1 | -1,
): void {
  forEachRowInRange(grid, tower, (row, start, end) => {
    for (let col = start; col < end; col++)
      coverCounts[row * grid.columns + col] += delta;
  });
}

function countCovered(grid: LandGrid, coverCounts: Uint16Array): number {
  let covered = 0;
  for (let i = 0; i < coverCounts.length; i++)
    if (grid.land[i] && coverCounts[i] > 0) covered++;
  return covered;
}

export function measureLandCoverage(
  grid: LandGrid,
  towers: readonly MapPoint[],
): number {
  if (grid.landCells === 0) return 0;
  const coverCounts = new Uint16Array(grid.land.length);
  for (const tower of towers) addTower(grid, coverCounts, tower, 1);
  return countCovered(grid, coverCounts) / grid.landCells;
}

/** The land cell from which a tower would reveal the most uncovered land. */
function findBestSpot(
  grid: LandGrid,
  coverCounts: Uint16Array,
): { tower: MapPoint; gain: number } | null {
  const { columns, rows, land } = grid;
  // Running totals per row, so the gain of a run of cells is one subtraction.
  const stride = columns + 1;
  const uncovered = new Uint32Array(stride * rows);
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < columns; col++) {
      const cell = row * columns + col;
      uncovered[row * stride + col + 1] =
        uncovered[row * stride + col] +
        (land[cell] && coverCounts[cell] === 0 ? 1 : 0);
    }
  }

  let best: { tower: MapPoint; gain: number } | null = null;
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < columns; col++) {
      if (!land[row * columns + col]) continue;
      const tower = {
        x: grid.originX + (col + 0.5) * grid.cellCm,
        y: grid.originY + (row + 0.5) * grid.cellCm,
      };
      let gain = 0;
      forEachRowInRange(grid, tower, (r, start, end) => {
        gain += uncovered[r * stride + end] - uncovered[r * stride + start];
      });
      if (gain > (best?.gain ?? 0)) best = { tower, gain };
    }
  }
  return best;
}

/**
 * Suggests up to `count` towers that together cover as much land as possible
 * on top of the `built` ones, ordered by how much land each adds. Returns
 * fewer when the land runs out first.
 */
export function suggestRadarTowers(
  grid: LandGrid,
  built: readonly MapPoint[],
  count: number,
): RadarSuggestion[] {
  const coverCounts = new Uint16Array(grid.land.length);
  for (const tower of built) addTower(grid, coverCounts, tower, 1);

  const towers: MapPoint[] = [];
  while (towers.length < count) {
    const best = findBestSpot(grid, coverCounts);
    if (!best) break;
    towers.push(best.tower);
    addTower(grid, coverCounts, best.tower, 1);
  }

  // Each early pick ignored the later ones, so move every tower to its best
  // spot given all the others until none of them can improve.
  for (let pass = 0; pass < MAX_REFINEMENT_PASSES; pass++) {
    let improved = false;
    for (let i = 0; i < towers.length; i++) {
      const before = countCovered(grid, coverCounts);
      addTower(grid, coverCounts, towers[i], -1);
      const without = countCovered(grid, coverCounts);
      const best = findBestSpot(grid, coverCounts);
      if (best && best.gain > before - without) {
        towers[i] = best.tower;
        improved = true;
      }
      addTower(grid, coverCounts, towers[i], 1);
    }
    if (!improved) break;
  }

  return orderByAddedLand(grid, built, towers);
}

function orderByAddedLand(
  grid: LandGrid,
  built: readonly MapPoint[],
  towers: readonly MapPoint[],
): RadarSuggestion[] {
  const coverCounts = new Uint16Array(grid.land.length);
  for (const tower of built) addTower(grid, coverCounts, tower, 1);
  let covered = countCovered(grid, coverCounts);

  const cellKm2 = (grid.cellCm / 100_000) ** 2;
  const remaining = [...towers];
  const ordered: RadarSuggestion[] = [];
  while (remaining.length > 0) {
    let bestIndex = -1;
    let bestGain = 0;
    remaining.forEach((tower, index) => {
      let gain = 0;
      forEachRowInRange(grid, tower, (row, start, end) => {
        for (let col = start; col < end; col++) {
          const cell = row * grid.columns + col;
          if (grid.land[cell] && coverCounts[cell] === 0) gain++;
        }
      });
      if (gain > bestGain) {
        bestIndex = index;
        bestGain = gain;
      }
    });
    if (bestIndex === -1) break;
    const [tower] = remaining.splice(bestIndex, 1);
    addTower(grid, coverCounts, tower, 1);
    covered += bestGain;
    ordered.push({
      ...tower,
      addedAreaKm2: bestGain * cellKm2,
      totalCoverage: covered / grid.landCells,
    });
  }
  return ordered;
}
