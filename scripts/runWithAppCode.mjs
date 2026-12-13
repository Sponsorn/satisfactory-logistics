// Runs a script that imports app code (`@/...`). tsx can't: Node's ESM loader
// rejects named imports from CommonJS packages such as lodash, so bundle first.
// Usage: node scripts/runWithAppCode.mjs scripts/someScript.ts
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { build } from 'esbuild';

const entry = process.argv[2];
if (!entry) {
  console.error('Usage: node scripts/runWithAppCode.mjs <script.ts>');
  process.exit(1);
}

// Inside node_modules so `highs` (left external for its .wasm) resolves.
const outfile = path.resolve(
  'node_modules/.cache/run-with-app-code',
  `${path.basename(entry, path.extname(entry))}.mjs`,
);

await build({
  entryPoints: [entry],
  outfile,
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  tsconfig: 'tsconfig.json',
  external: ['highs'],
  banner: {
    js: "import { createRequire as __slCreateRequire } from 'node:module'; const require = __slCreateRequire(import.meta.url);",
  },
  define: {
    'import.meta.env.DEV': 'false',
    'import.meta.env': '{}',
  },
  logLevel: 'warning',
});

const result = spawnSync(process.execPath, [outfile], { stdio: 'inherit' });
process.exit(result.status ?? 1);
