import fs from 'node:fs';

// Writes src/blueprints/generator/pieces.json: the footprint and build cost of
// every buildable, read from the game docs. Run with `npm run parse-blueprint-pieces`.

const docs = JSON.parse(
  fs.readFileSync('data/docs-en.json', 'utf8').replace(/^\uFEFF/, ''),
) as { Classes: Record<string, string>[] }[];
const classes = docs.flatMap(group => group.Classes);

const VECTOR = String.raw`\(X=([-\d.]+),Y=([-\d.]+),Z=([-\d.]+)\)`;
const BOX = new RegExp(`ClearanceBox=\\(Min=${VECTOR},Max=${VECTOR}`);
const ROTATION =
  /RelativeTransform=\(Rotation=\(X=([-\d.]+),Y=([-\d.]+),Z=([-\d.]+),W=([-\d.]+)\)/;

function footprint(c: Record<string, string>): [number, number] | null {
  const box = c.mClearanceData?.match(BOX);
  if (box) {
    const n = box.slice(1).map(Number);
    const size = [n[3] - n[0], n[4] - n[1], n[5] - n[2]];
    const r = c.mClearanceData.match(ROTATION);
    if (!r) return [size[0], size[1]];
    const [x, y, z, w] = r.slice(1).map(Number);
    const m = [
      [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
      [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
    ];
    return m.map(row =>
      row.reduce((sum, v, i) => sum + Math.abs(v) * size[i], 0),
    ) as [number, number];
  }
  if (c.mWidth && c.mDepth) return [Number(c.mDepth), Number(c.mWidth)];
  return null;
}

const costs = new Map<string, Record<string, number>>();
for (const c of classes) {
  const product = c.mProduct?.match(/\.(Desc_\w+_C)/)?.[1];
  if (!product || !c.mProducedIn?.includes('BuildGun')) continue;
  const cost: Record<string, number> = {};
  for (const m of c.mIngredients.matchAll(/\.(\w+_C)'?"?,Amount=(\d+)/g)) {
    cost[m[1]] = Number(m[2]);
  }
  costs.set(product, cost);
}

const pieces: Record<string, unknown> = {};
for (const c of classes) {
  if (!c.ClassName.startsWith('Build_')) continue;
  const size = footprint(c);
  pieces[c.ClassName] = {
    name: c.mDisplayName,
    size: size?.map(v => Math.round(v)) ?? null,
    cost: costs.get(c.ClassName.replace(/^Build_/, 'Desc_')) ?? null,
  };
}
fs.writeFileSync(
  'src/blueprints/generator/pieces.json',
  `${JSON.stringify(pieces, null, 1)}\n`,
);
console.log(`Wrote ${Object.keys(pieces).length} pieces`);
