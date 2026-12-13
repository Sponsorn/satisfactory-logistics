import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { AlternateMetricsFile } from '@/recipes/alternates/AlternateMetrics';
import { isAlternateRecipe } from '@/recipes/alternates/alternatePools';
import { measureAlternate } from '@/recipes/alternates/measureAlternate';
import { AllFactoryRecipes } from '@/recipes/FactoryRecipe';
import { loadHighs } from '@/solver/algorithm/solveProduction';

// Entry point for `npm run rank-alternates`, bundled by runWithAppCode.mjs.
// Run after `npm run parse-docs`.

// Low enough that late-game products stay within world resource caps; the
// score only uses ratios, so the rate itself does not matter.
const TARGET_PER_MIN = 1;
// Relative to the repo root, where npm runs scripts.
const OUTPUT = path.resolve('src/recipes/AlternateRecipeMetrics.json');

const highs = await loadHighs();
const alternates = AllFactoryRecipes.filter(isAlternateRecipe).sort((a, b) =>
  a.id.localeCompare(b.id),
);

const file: AlternateMetricsFile = {
  version: 1,
  generatedAt: new Date().toISOString(),
  targetPerMin: TARGET_PER_MIN,
  entries: alternates.map(recipe =>
    measureAlternate(highs, recipe, TARGET_PER_MIN),
  ),
};

fs.writeFileSync(OUTPUT, `${JSON.stringify(file, null, 2)}\n`);
// `npm run lint` checks src/, so leave the file in Biome's format.
spawnSync('npx', ['biome', 'format', '--write', 'src/recipes/AlternateRecipeMetrics.json'], {
  stdio: 'inherit',
  shell: true,
});

const noBaseline = file.entries.filter(e => !e.baseline && !e.reason);
const unplanned = file.entries.filter(e => !e.alternate);
console.error(`Wrote ${file.entries.length} alternates to ${OUTPUT}`);
console.error(`No baseline: ${noBaseline.map(e => e.recipeId).join(', ') || 'none'}`);
console.error(
  `Could not be planned: ${unplanned.map(e => `${e.recipeId} (${e.reason})`).join(', ') || 'none'}`,
);
