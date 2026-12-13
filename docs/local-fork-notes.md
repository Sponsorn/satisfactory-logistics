# Local fork notes

Investigation of the upstream code at `bbd951f` (v0.15.1) as a base for a local MCP connector. Written 2026-12-13.

Each statement is marked by how it was checked:

- **[ran]**: executed and observed on this machine (Windows 11, Node 24.22.1, npm 11.19.1).
- **[read]**: read in the source but not executed.
- **[inferred]**: a conclusion drawn from the code, not confirmed by running it.

## Running it

- **[ran]** `npm install` then `npm run dev` serves the app at http://localhost:5173. npm 11 skipped the install scripts of five packages (esbuild, sharp, @sentry/cli, @parcel/watcher, core-js). Dev, tests and esbuild bundling still work. Not checked: `npm run build` and `parse-docs --with-images`, which needs sharp.
- **[ran]** npm 11 rewrites `package-lock.json` on install (it drops one `"dev": true` on `fsevents`). I reverted it. Running `git checkout package-lock.json` after installs keeps the tree clean.
- **[ran]** The clone path in this session is long. `git clone` failed with "Filename too long" until `core.longpaths=true` was set, and it is now set in this repo's git config.
- **[ran]** Calculator: 60 Iron Plate/min with the default recipes solves to 90 Iron Ore/min, 3 Smelters and 3 Constructors. "Add to Game" saved it as a factory, and the factory survived a page reload.
- **[ran]** `npx vitest run src/solver`: 11 files and 37 tests pass.

## Without Supabase

Supabase is not configured through env vars. `src/core/supabase.ts` hardcodes upstream's project URL and publishable key, so the fork talks to rockfactory's hosted project whenever a feature uses it. There is no "unconfigured" mode, only "not logged in".

- **[ran]** Logged out, startup makes no requests to `supabase.co`. `AuthSessionManager` calls `auth.getSession()`, which with no stored session reads local storage only **[read]**. Factories, calculator, save and reload all worked with no account.
- **[read]** These features need a Supabase login and will not work without an account:
  - Login (Discord, Google)
  - Cloud save and load, realtime sync and presence (`src/games/sync/*`, `src/games/save/*Remote*`)
  - Backup history (`BackupHistoryModal`)
  - Sharing a game (`src/games/page/share/*`)
  - Sharing a calculator (`SolverShareButton` opens the login modal when there is no session), and opening shared links (`/factories/calculator/shared/:id`, `SharedGameImporterPage`)
  - Deleting a game from the server, and the game players list (`GameDeleteButton`, `GamePlayers`)

  I did not click through each of these logged out.
- Other outbound traffic a no-accounts user may care about:
  - **[read]** `index.html` loads the Umami analytics script from `cloud.umami.is`. **[ran]** In the preview browser, a resource failed with `ERR_NAME_NOT_RESOLVED` on every page load. I did not identify which URL it was. Nothing visible broke.
  - **[read]** Sentry (`src/main.tsx`) is disabled in dev (`enabled: !import.meta.env.DEV`) but enabled in production builds, reporting to upstream's DSN with session replay.
  - **[ran]** `sentryVitePlugin` in `vite.config.ts` prints "Sending telemetry data ... to Sentry" whenever Vite starts, including under vitest.
  - The footer links to Ko-fi, Featurebase and Discord. These are links only.

## 1. Solver

**Where.** `src/solver/algorithm/solveProduction.tsx` exports `solveProduction(highs, request)` and `loadHighs()`. It uses HiGHS (`highs` npm package, WASM) and builds a graphology graph in `SolverContext.ts`. The supporting steps live in `algorithm/request`, `compute`, `consolidate` and `solve`.

**Input** (`SolverProductionRequest`, which extends `SolverRequest` in `src/solver/store/Solver.ts`) **[read]**:

| Field | Meaning |
|---|---|
| `outputs: FactoryOutput[]` | `{ resource: 'Desc_IronPlate_C', amount: 60, objective?: 'default' \| 'max', somersloops?, destination? }`, rates per minute |
| `inputs: FactoryInput[]` | `{ resource, amount, constraint?: 'input' \| 'exact' \| 'max', factoryId?, forceUsage?, nodeIds? }` |
| `allowedRecipes?: string[]` | Recipe ids such as `Recipe_IronPlate_C`. **If omitted, every recipe, including alternates, is allowed.** |
| `blockedResources?`, `blockedBuildings?` | Resource or building ids to exclude |
| `resourcesAmount?: Record<id, number>` | Caps on raw resources |
| `objective?` | `'minimize_resources' \| 'minimize_power' \| 'minimize_area'` |
| `nodes?: Record<nodeId, SolverNodeState>` | Per-machine overclock, somersloops, amplification |
| `recipeMultiplier?`, `powerConsumptionMultiplier?`, `outputConsumers?`, `showOutputFactoriesNodes?` | Game settings and links between factories |

**[ran]** The app's default recipe set is `getAllDefaultRecipesIds()` in `src/recipes/graph/getAllDefaultRecipes.ts` (145 recipes). Without it, the 60 iron plate test picked Pure Iron Ingot, Coated Iron Plate and an oil and rubber chain. With it, the result matched the UI.

**Output** **[ran]**: `{ result, nodes, edges, graph, context }`, or `null` if HiGHS throws.

- `result` is the raw `HighsSolution`. Check `result.Status === 'Optimal'`.
- `nodes` are React Flow (`@xyflow/react`) `Node` objects with `position: {0,0}`. Layout happens later in the UI. Node types:
  - `Machine`: `data.recipe`, `data.resource` and `data.value`, where value is the main product's rate per minute (60 for the plate recipe), not a building count. Building counts are computed in the UI (`calculateMachineNodeBuildings`).
  - `Resource`: raw inputs.
  - `Byproduct`: final outputs and surplus.
  - `OutputConsumer` and `UnallocatedOutput`.
- `edges` carry per-ingredient flow rates.

**Can it run in plain Node?** Yes, with one caveat **[ran]**:

- Bundled with esbuild (`--bundle --platform=node --format=esm --external:highs`, with the `@/` alias resolved from `tsconfig.json`), a script that imports `solveProduction` solves in Node 24 with `typeof window === 'undefined'`. `loadHighs()` already handles Node by skipping `locateFile` when `process` exists.
- Running the TS source directly with `npx tsx` fails, but not because of React. `src/recipes/FactoryBuilding.ts` does `import { sortBy } from 'lodash'`, and Node's ESM loader rejects named imports from CommonJS lodash. Bundling sidesteps it, and so does vitest, which is how the existing tests run it.
- No zustand store and no DOM are touched.

**What ties it to the UI** (from the esbuild metafile: 22 `src` files in the bundle) **[ran]**:

- `solveProduction.tsx` imports `useEffect`, `useRef` and `useState` from `react` for the `useHighs()` hook in the same file. It also imports `MarkerType`, a runtime enum, from `@xyflow/react`. Together these pull react, react-dom, @xyflow/react and the d3 modules into a Node bundle. They load fine, they are just dead weight.
- `src/recipes/FactoryItem.tsx` imports `IconBolt` from `@tabler/icons-react`.
- `src/core/logger/log.ts` uses `chalk` and `loglevel`. Harmless.
- The remaining imports from layout node components (`IMachineNodeData` and others) are `import type` and erased.
- The UI integration is `src/solver/page/useSolverSolution.ts`, which reads the request from the store and the factory's inputs and outputs, then calls `solveProduction`.

## 2. Game data

**[read]** by a helper agent. I confirmed the loader imports in `FactoryItem.tsx` and `FactoryBuilding.ts` myself.

- Runtime data is JSON in `src/recipes/`, statically imported into the bundle:
  - `FactoryItems.json` via `FactoryItem.tsx` (`AllFactoryItems`, `AllFactoryItemsMap`)
  - `FactoryRecipes.json` via `FactoryRecipe.ts` (`AllFactoryRecipes`, `AllFactoryRecipesMap`)
  - `FactoryBuildings.json` via `FactoryBuilding.ts`
  - `FactorySchematics.json` via `FactorySchematic.ts`
  - `FactoryMilestoneOnlyUnlocks.json`
  - `WorldResourceNodes.json`
  - `WorldCollectibles.json`
- Resource extraction caps are hardcoded in `WorldResources.ts`. `FactoryItemId.ts` and `FactoryRecipeId.ts` are generated id types.
- `npm run parse-docs` runs `tsx scripts/parseDocs.ts`:
  - It reads `data/docs-en.json`, the game's Docs JSON, which is committed (about 5 MB). It also reads the existing output JSON so recipe indexes stay stable between runs.
  - It runs the parsers in `scripts/parsers/` (items, buildings, recipes, schematics, milestone unlocks) and writes the JSON and generated id `.ts` files back into `src/recipes/`.
  - `--with-images` resizes icons with sharp from an FModel export in `data/assets/FactoryGame/` (gitignored, not in the repo) into `public/images/game/`.
  - **[inferred]** The fresh Docs file normally comes from the game install's `CommunityResources/Docs/` folder. The repo only says "via FModel or game files".
- `WorldResourceNodes.json` comes from a separate script, `npm run extract-world-nodes`, which needs a 100 MB `Persistent_Level.json` exported with FModel.
- I did not run `parse-docs`, so I can't say whether it reproduces the committed JSON byte for byte.

## 3. Factory storage

**[ran]** Everything persists in **IndexedDB**: database `keyval-store`, store `keyval`, a single key `zustand:persist`. It is written by zustand `persist` through `idb-keyval` (`src/core/zustand.ts`), currently at `version: 10`, with migrations. `gameSave`, `peers`, `mapSelection` and `mapInfrastructure` are not persisted. Nothing relevant is in localStorage (only log levels and UI flags). Supabase is used only when logged in.

Persisted shape after the iron plate test **[ran]** (trimmed):

```jsonc
{
  "version": 10,
  "state": {
    "games": { "selected": "<gameId>", "games": { "<gameId>": { "id", "name": "First Game", "factoriesIds": ["<fid>"], "settings": {...} } } },
    "factories": { "factories": { "<fid>": {
      "id": "<fid>", "name": "Iron Plates Test", "progress": "draft",
      "inputs": [], "outputs": [{ "resource": "Desc_IronPlate_C", "amount": 60 }]
    } } },
    "solvers": { "instances": { "<fid>": {
      "id": "<fid>", "isFactory": true, "isOwner": true,
      "request": { "allowedRecipes": [/* 145 ids */], "objective": "minimize_resources" },
      "layout": { "r138": { "x": 0, "y": 0 }, ... }   // node positions
    } } },
    "auth": {...}, "factoryView": {...}, "charts": {...}, "tutorial": {...}, "notesUi": {...}, "map": {...}
  }
}
```

The calculator result is **not stored**. A factory is its `Factory` record (inputs and outputs), plus a `SolverInstance` with the same id (request, optional per-node `nodes` state, optional `layout`). The app re-solves on every view. So to make a solved factory appear, an outside tool only has to write the factory and its request; the app redraws the flow chart.

**Import and export formats that already exist** **[read]**, in `src/games/store/gameFactoriesActions.ts`:

- **Single factory**, `SerializedFactory`, `schemaVersion: 1`:

  ```json
  { "schemaVersion": 1, "kind": "factory", "exportedAt": "<ISO>", "gameName": "optional",
    "factory": { "id": "...", "name": "...", "inputs": [], "outputs": [...] },
    "solver": { "id": "...", "request": { "allowedRecipes": [...], "objective": "minimize_resources" } } }
  ```

  It is exported from the factory actions menu (`FactoryActionsMenu.tsx`, copy or download). It is imported by the "Import factory" button on the Factories page, from a **file or the clipboard** (`useImportFactory.ts`), via `importSerializedFactoryIntoCurrentGame`. That function assigns a new id, renames on name clashes, drops cross-factory links, and marks the solver as local and owned.
- **Whole game**, `SerializedGame`: `{ game, factories[], solvers[] }`. It is exported and imported as JSON in `ImportFactoriesModal.tsx`.
- `ImportFromToolsModal.tsx` and `parseToolsExportedFile.ts` import from other tools.

I have not exercised the factory or game import end to end in the browser. The formats above come from the types and import code.

## 4. Save file import

**[read]** by a helper agent, not re-read line by line by me.

- Save files are parsed in a Web Worker (`src/recipes/savegame/parseSavegameWorker.ts`) with `@etothepii/satisfactory-file-parser` v4. The parser's streaming JSON API is used together with `@streamparser/json`, plus local patches (`parserPatches.ts`) for running out of memory on big saves.
- Entry points: the Recipes drawer in the calculator (`ImportSavegameRecipesModal`) and the Map view drop zone. All go through `useSavegameImport()`.
- Extracted (`inspectSavegame.ts`):
  - available (unlocked) recipes, from `FGRecipeManager.mAvailableRecipes`
  - resource nodes in use by miners and extractors
  - player positions
  - randomizer overrides for resource nodes
  - collected collectibles
  - optionally, the built infrastructure (buildables and splines) for the map
- Not extracted: production rates, or which recipe each machine runs **[inferred from the fields extracted]**.
- Applied via `updateGameFromSavegame` (`gamesSlice.ts`): `game.allowedRecipes`, `game.usedNodes`, `game.collectedItems` and `game.savegameNodeOverrides`. The Recipes drawer also sets `allowedRecipes` on the open solver.
- The parser also runs in plain Node: `scripts/dumpSavegame.ts` (`npm run dump-save`) uses the eager `Parser.ParseSave`. I did not run it, and I have no save file here.

## 5. Connector options

All options share part (a): the MCP server runs the solver in Node by bundling `solveProduction` with esbuild, as tested above. Recipes come from `getAllDefaultRecipesIds()` or a recipe list from a save file. The server returns a summary (machines = `value` ÷ the recipe's rate per minute, raw inputs, power) for Claude to reason about. The options differ in how the factory gets into the running app (part b).

### A. Write a `SerializedFactory` file, import by hand

The MCP tool writes `<name>.factory.json` (or puts it on the clipboard). You click Factories → Import factory → file or paste.

- App changes: **none**.
- New: `tools/mcp-server/` with the server, the solver bundle step and a JSON writer. About 300 to 500 lines.
- Pros: zero changes to app code, uses a supported format, survives upstream merges.
- Cons: one manual step per factory.

### B. Dev-server bridge: push straight into the open tab (recommended)

The MCP server POSTs a `SerializedFactory` to the Vite dev server, for example `POST /__mcp/factory`. A small Vite plugin relays it over the existing HMR websocket (`server.ws.send`). A dev-only client module listens with `import.meta.hot.on(...)` and calls `useStore.getState().importSerializedFactoryIntoCurrentGame(newId, payload)`, then navigates to the factory. Because results aren't stored, the app solves and draws the flow chart itself.

- Files that change:
  - `vite.config.ts`: register the plugin, about 5 lines
  - new `scripts/vite-mcp-bridge.ts`: about 40 lines
  - new `src/dev/mcpBridge.ts`: about 40 lines
  - `src/main.tsx`: one guarded `import.meta.env.DEV` import
- Plus the same `tools/mcp-server/` as A, about 400 lines.
- Pros: factories appear live with no clicks. The bridge could later also read state back (list factories, current allowed recipes). The patch is small and dev-only, so production stays as upstream.
- Cons: it only works while `npm run dev` runs with the tab open. Persistence still goes through the browser's IndexedDB, so the app must be open for a write to land.

### C. Local backend in place of hosted Supabase

Run a local Supabase (`supabase/` in the repo has the schema) or a fake, point `src/core/supabase.ts` at it, and have the MCP server write games through the same tables the realtime sync reads.

- Files that change: `src/core/supabase.ts` (configurable URL and key), local Supabase setup, plus MCP code that writes rows.
- Size: large, and it brings back the login flow you don't want, because sync is tied to a Supabase session.
- Pros: works with the tab closed.
- Cons: heaviest option, needs Docker or a Supabase CLI stack and accounts, and couples the connector to the sync protocol.

**Recommendation: B**, built on A. Write the `SerializedFactory` producer first: it is the shared core, and it works on its own as a fallback. Then add the small dev-only bridge so factories show up live. A related cleanup is worth doing separately: the solver bundle drags in React and xyflow only because of `useHighs` and `MarkerType`. Moving those two out of `solveProduction.tsx` would make the Node bundle lean. That is a refactor, so I left it out of this session.

## 6. Connector as built (option B)

Built on branch `feat/mcp-connector`. Setup and tool reference: [tools/mcp-server/README.md](../tools/mcp-server/README.md).

Files:

- `scripts/vite-mcp-bridge.ts`: new, dev-only Vite plugin
- `src/dev/mcpBridge.ts`: new, the tab-side listener
- `vite.config.ts`: 2 lines added
- `src/main.tsx`: 4 lines added
- `tools/mcp-server/`: new, with its own package.json (MCP SDK and zod), so the app's dependencies and lockfile are unchanged

What I checked on this machine:

- **[ran]** `read_save` on the real autosave: session "noname", 25.1 hours, 255 unlocked recipes (18 alternates), building counts and production lines.
- **[ran]** `solve_production` with the save's recipes chose the unlocked Stitched Iron Plate and Iron Wire alternates for 10 Reinforced Iron Plate/min.
- **[ran]** `create_factory` added that plan to the open tab. The tab navigated to it, and its flow chart matched the server's building counts.
- **[ran]** The save watcher picked up a newly written save about 4 seconds after it landed and parsed it in 0.5 s. With `SL_AUTO_SYNC_SAVE=1` it pushed the unlocks to the app's game.
- **[ran]** With the app unreachable, `create_factory` wrote a `.factory.json` file instead.
- **[ran]** The bridge rejects requests that carry an `Origin` header or lack the `x-sl-mcp` header.
- **[ran]** `npm run lint` shows no errors and the same 43 warnings as before. `npm run check-types` is clean, and all 187 tests pass.
- **[ran]** The game currently autosaves every 5 minutes, judging by the autosave file times, rotating through `<session>_autosave_0..2.sav`.

Not done: I haven't registered the server with Claude Code or Claude Desktop. The README has the commands.
