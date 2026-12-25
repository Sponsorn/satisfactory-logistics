import { expect, test } from 'vitest';
import landMask from '../radar/landMask.json';
import { MAP_AREAS } from './mapAreas';

test('names each area once', () => {
  const names = MAP_AREAS.map(area => area.name);
  expect(new Set(names).size).toBe(names.length);
});

test('places every area on or next to land', () => {
  // Arrange
  const { rows } = landMask as { rows: string[] };
  const cellMeters = 7500 / rows.length;
  const reach = Math.ceil(300 / cellMeters);
  const water = rows[0][0];

  // Act
  const offLand = MAP_AREAS.filter(({ x, y }) => {
    const column = Math.floor((x + 3247) / cellMeters);
    const row = Math.floor((y + 3750) / cellMeters);
    return !rows
      .slice(Math.max(0, row - reach), row + reach + 1)
      .some(line =>
        [...line.slice(Math.max(0, column - reach), column + reach + 1)].some(
          cell => cell !== water,
        ),
      );
  });

  // Assert
  expect(offLand).toEqual([]);
});
