// Bundles the server, the app's solver and the save parser into one Node ESM file.
// `highs` stays external so it finds its .wasm in the repo's node_modules.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const here = path.dirname(fileURLToPath(import.meta.url));

await build({
  entryPoints: [path.join(here, 'src/server.ts')],
  outfile: path.join(here, 'dist/server.mjs'),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  tsconfig: path.join(here, 'tsconfig.json'),
  external: ['highs'],
  // Some bundled CommonJS packages call require() at runtime.
  banner: {
    js: "import { createRequire as __slCreateRequire } from 'node:module'; const require = __slCreateRequire(import.meta.url);",
  },
  define: {
    'import.meta.env.DEV': 'false',
    'import.meta.env': '{}',
  },
  logLevel: 'warning',
});
console.error('Built dist/server.mjs');
