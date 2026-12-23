import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import sharp from 'sharp';

/**
 * Classifies the map artwork into dry land and everything else (water, void),
 * and writes the result as a coarse grid for the radar tower suggestions.
 */

const TILES_BASE_URL =
  process.env.VITE_MAP_TILES_BASE_URL ??
  'https://satisfactory-logistics-maps.fra1.cdn.digitaloceanspaces.com/map/v2';
const OUT_FILE = resolve(
  import.meta.dirname,
  '../src/map/radar/landMask.json',
);

const ZOOM = 2;
const TILE_SIZE = 256;
const TILES_PER_SIDE = 2 ** ZOOM;
/** 150 cells across the 7.5 km map makes each cell 50 m wide. */
const CELLS_PER_SIDE = 150;

function isLand(r: number, g: number, b: number): boolean {
  // Terrain is tan and water is blue. The glow around the void is neutral
  // grey, so it fails the warmth test and is too dark for the snow test.
  const isTan = r - b >= 8 && r > 60;
  const isSnow = Math.min(r, g, b) > 170;
  return isTan || isSnow;
}

async function main() {
  const land = new Uint32Array(CELLS_PER_SIDE ** 2);
  const total = new Uint32Array(CELLS_PER_SIDE ** 2);
  const imageSize = TILE_SIZE * TILES_PER_SIDE;

  for (let tileX = 0; tileX < TILES_PER_SIDE; tileX++) {
    for (let tileY = 0; tileY < TILES_PER_SIDE; tileY++) {
      const url = `${TILES_BASE_URL}/${ZOOM}/${tileX}/${tileY}.webp`;
      const response = await fetch(url);
      if (!response.ok) throw new Error(`${response.status} for ${url}`);
      const { data, info } = await sharp(
        Buffer.from(await response.arrayBuffer()),
      )
        .removeAlpha()
        .toColourspace('srgb')
        .raw()
        .toBuffer({ resolveWithObject: true });
      if (info.width !== TILE_SIZE || info.height !== TILE_SIZE)
        throw new Error(`Unexpected tile size for ${url}`);

      for (let y = 0; y < TILE_SIZE; y++) {
        for (let x = 0; x < TILE_SIZE; x++) {
          const col = Math.floor(
            ((tileX * TILE_SIZE + x + 0.5) / imageSize) * CELLS_PER_SIDE,
          );
          const row = Math.floor(
            ((tileY * TILE_SIZE + y + 0.5) / imageSize) * CELLS_PER_SIDE,
          );
          const cell = row * CELLS_PER_SIDE + col;
          const p = (y * TILE_SIZE + x) * info.channels;
          total[cell]++;
          if (isLand(data[p], data[p + 1], data[p + 2])) land[cell]++;
        }
      }
    }
  }

  const rows = Array.from({ length: CELLS_PER_SIDE }, (_, row) =>
    Array.from({ length: CELLS_PER_SIDE }, (_, col) => {
      const cell = row * CELLS_PER_SIDE + col;
      return land[cell] * 2 >= total[cell] ? '#' : '.';
    }).join(''),
  );
  await writeFile(OUT_FILE, `${JSON.stringify({ rows }, null, 2)}\n`);

  const landCells = rows.join('').split('#').length - 1;
  console.log(`Wrote ${OUT_FILE}: ${landCells} land cells`);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
