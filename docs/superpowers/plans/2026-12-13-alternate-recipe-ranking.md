# Alternate Recipe Ranking Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Codex page at `/codex/alternates` that ranks every alternate recipe by a score computed from precomputed solver metrics, penalising belt-heavy chains.

**Architecture:** A tsx script solves a baseline plan and an alternate plan per alternate recipe with the app's own HiGHS solver and writes raw metrics to `src/recipes/AlternateRecipeMetrics.json`. The page imports that JSON and scores it with a pure function, so weights can change without re-solving.

**Tech Stack:** TypeScript (strict), React + Mantine, Zustand store, HiGHS via `@/solver/algorithm/solveProduction`, Vitest, Biome, tsx.

**Spec:** `docs/superpowers/specs/2026-12-13-alternate-recipe-ranking-design.md`

## Global Constraints

- Use the `@/` alias for cross-directory imports; omit file extensions except `.json`.
- No em dashes in comments, UI copy or commit messages.
- Biome formatting: single quotes, trailing commas, `arrowParentheses: asNeeded`.
- Tests are `*.test.ts`, Arrange-Act-Assert, named for behavior; they call the real solver (no mocks).
- Do not hand-edit `src/recipes/*.json` except the generated `AlternateRecipeMetrics.json`, which is only written by the script.
- Target rate: 60 per minute of the alternate's main product (`products[0]`).
- Weights: raw resources 0.40, belt load 0.25, power 0.20, complexity 0.15.
- Per-metric contribution `-log2(ratio)` clamped to [-2, 2]; `score = clamp(50 + 25 * weightedSum, 0, 100)`.
- New discoverable UI gets `data-tutorial-id`: `codex-alternates-card`, `codex-alternates-table`, `codex-alternates-owned-filter`.
- Definition of done: `npm run lint`, `npm run check-types`, `npm test -- --run` all clean.

## Review Focus

1. **Fluid-product alternates** (Diluted Fuel, Pure Aluminum Ingot's water side): belt load may be 0 in both plans. Expected: ratio treated as 1, no NaN or Infinity in the score. Test in Task 4.
2. **A metric that is 0 in the baseline and above 0 in the alternate** (belt load, byproducts). Expected: contribution is the clamp floor (-2), not Infinity. Test in Task 4.
3. **The solver satisfies the product without the alternate** (the product is also a byproduct of a pool recipe, e.g. Heavy Oil Residue). Expected: entry lands in "Could not be planned" with reason "made without this recipe", not ranked as if measured. Test in Task 2.
4. **Stale JSON after a game patch:** an entry whose `recipeId` is no longer in `AllFactoryRecipesMap`. Expected: skipped by the ranker, page still renders. Test in Task 4.
5. **Search or owned filter that matches nothing.** Expected: the table shows an empty-state line instead of a blank area. Test in Task 5.

---

## File Structure

| File | Responsibility |
|---|---|
| `src/recipes/alternates/AlternateMetrics.ts` | Types for metrics and the JSON file |
| `src/recipes/alternates/alternatePools.ts` | Base pool, per-alternate pool, required-alternate lookup |
| `src/recipes/alternates/measureAlternate.ts` | Solve two plans for one alternate and turn solutions into metrics |
| `scripts/rankAlternates.ts` | Loop all alternates, write the JSON |
| `src/recipes/AlternateRecipeMetrics.json` | Generated data |
| `src/codex/alternates/scoreAlternates.ts` | Pure scoring, why text, grouping |
| `src/codex/alternates/CodexAlternatesPage.tsx` | The page |
| `src/codex/alternates/useOwnedAlternates.ts` | Owned set from the selected game |

---

### Task 1: Recipe pools

**Files:**
- Create: `src/recipes/alternates/AlternateMetrics.ts`, `src/recipes/alternates/alternatePools.ts`
- Test: `src/recipes/alternates/alternatePools.test.ts`

**Interfaces:**
- Produces (types, in `AlternateMetrics.ts`):
  ```ts
  export interface PlanMetrics {
    resources: Record<string, number>;   // raw item id -> per min
    scarcityCost: number;
    beltItemsPerMin: number;
    pipeFluidPerMin: number;
    powerMW: number;
    machines: number;                     // exact, unrounded
    recipeIds: string[];                  // distinct recipes in the plan
    byproducts: Record<string, number>;
  }
  export interface AlternateMetricsEntry {
    recipeId: string;
    productId: string;
    mam: boolean;
    requires: string[];
    baseline: PlanMetrics | null;
    alternate: PlanMetrics | null;
    reason?: string;
  }
  export interface AlternateMetricsFile {
    version: 1;
    generatedAt: string;
    targetPerMin: number;
    entries: AlternateMetricsEntry[];
  }
  ```
- Produces (functions, in `alternatePools.ts`):
  - `isAlternateRecipe(recipe: FactoryRecipe): boolean` (name starts with `Alternate`)
  - `getBasePoolRecipeIds(): string[]`: `getAllDefaultRecipesIds()` plus `getAllMAMRecipeIds()` that are not alternates.
  - `getAlternatePoolRecipeIds(alternate: FactoryRecipe, extra?: string[]): string[]`: base pool minus every pool recipe whose products include `alternate.products[0].resource`, plus `alternate.id`, plus `extra`.
  - `findRequiredAlternates(alternate: FactoryRecipe): string[]`: for each ingredient that no base-pool recipe produces and `isWorldResource` rejects, the ids of alternates that produce it. One level only.
  - `findUnobtainableIngredients(alternate: FactoryRecipe): string[]`: ingredient ids that no recipe at all produces and are not world resources (Wood, Biomass).

- [ ] **Step 1: Write the failing tests** in `alternatePools.test.ts`:
  - `base pool includes MAM recipes that are not alternates`: contains `Recipe_Turbofuel_C`; contains no recipe for which `isAlternateRecipe` is true.
  - `alternate pool swaps the product's pool recipes for the alternate`: for `Recipe_Alternate_Screw_C`, result includes it and excludes `Recipe_Screw_C`.
  - `finds the alternate that makes an ingredient missing from the pool`: `findRequiredAlternates(Distilled Silica)` equals the id of Alternate: Quartz Purification (look ids up by name in the test via `AllFactoryRecipes.find`).
  - `reports hand-gathered ingredients`: `findUnobtainableIngredients(Alternate: Charcoal)` is non-empty and contains `Desc_Wood_C`.
- [ ] **Step 2: Run** `npx vitest run src/recipes/alternates/alternatePools.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement** the types and the five functions above.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** `feat(alternates): add recipe pools for alternate ranking`.

---

### Task 2: Measure one alternate

**Files:**
- Create: `src/recipes/alternates/measureAlternate.ts`
- Test: `src/recipes/alternates/measureAlternate.test.ts`

**Interfaces:**
- Consumes: Task 1 types and pool functions; `loadHighs`, `solveProduction`, `SolverProductionRequest` from `@/solver/algorithm/solveProduction`; `calculateMachineNodeBuildings` from `@/solver/layout/nodes/machine-node/postprocess/calculateMachineNodeBuildings`; `getWorldResourceMax` from `@/recipes/WorldResources`; `AllFactoryItemsMap`, `FactoryItemForm` from `@/recipes/FactoryItem`.
- Produces:
  - `measurePlan(highs: Highs, allowedRecipes: string[], productId: string, targetPerMin: number): PlanMetrics | null`: `null` when status is not `Optimal`. Request: `{ allowedRecipes, objective: 'minimize_resources', inputs: [], outputs: [{ resource: productId, amount: targetPerMin }] }` (same shape as `tools/mcp-server/src/solve.ts` `resolvePlan`).
  - `measureAlternate(highs: Highs, alternate: FactoryRecipe, targetPerMin: number): AlternateMetricsEntry`

Metric rules (from the solution's nodes):
- Machine node: `b = calculateMachineNodeBuildings(node.data, null)`; `machines += b.buildingsAmount`; `powerMW += b.totalPower`; each ingredient's per-minute rate is `ingredient.amount * 60 / recipe.time * b.buildingsAmount`, added to `beltItemsPerMin` when the item's `form` is `Solid`, else to `pipeFluidPerMin`.
- Resource node with `isRaw`: add to `resources`; `scarcityCost += value / getWorldResourceMax(id, 'weight')` (skip when max is 0).
- Byproduct node: add to `byproducts`.

`measureAlternate` order:
1. `unobtainable = findUnobtainableIngredients(alternate)`; if non-empty, return `alternate: null`, `reason: 'needs hand-gathered ' + item names joined by ', '`.
2. `baseline = measurePlan(base pool)`.
3. `alternate = measurePlan(getAlternatePoolRecipeIds(alt))`; if `null`, `requires = findRequiredAlternates(alt)` and retry once with them as `extra`.
4. If still `null`: `reason: 'no feasible plan'`.
5. If the plan's `recipeIds` does not contain `alternate.id`: set `alternate: null`, `reason: 'made without this recipe'`.
6. `mam = isMAMRecipe(alternate.id)`.

- [ ] **Step 1: Write the failing tests** (load HiGHS once in `beforeAll` with `loadHighs()`):
  - `cast screws plan moves more belt items than the default screw plan`: entry for `Recipe_Alternate_Screw_C`; `alternate.beltItemsPerMin > baseline.beltItemsPerMin`; `alternate.recipeIds` contains the alternate id.
  - `adds the alternate an ingredient depends on`: Distilled Silica entry has `requires` equal to `[quartzPurificationId]` and a non-null `alternate`.
  - `marks hand-gathered alternates as unplannable`: Alternate: Charcoal gives `alternate: null` and `reason` starting with `needs hand-gathered`.
  - `rejects a plan that makes the product without the alternate`: call `measureAlternate` on an alternate whose product is also a pool byproduct; pick one in the test by searching `AllFactoryRecipes` for an alternate producing `Desc_HeavyOilResidue_C`. If its plan uses the recipe, assert the entry is measured; otherwise assert `reason === 'made without this recipe'`. (Pins the step 5 rule either way.)
  - `baseline is null when the pool cannot make the product`: Automated Miner entry has `baseline: null`.
- [ ] **Step 2: Run** `npx vitest run src/recipes/alternates/measureAlternate.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement** `measurePlan` and `measureAlternate` per the rules above.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** `feat(alternates): measure alternate and baseline plans`.

---

### Task 3: Generate the metrics file

**Files:**
- Create: `scripts/rankAlternates.ts`, `src/recipes/AlternateRecipeMetrics.json` (generated)
- Modify: `package.json` (scripts), `CLAUDE.md` (Available Scripts table and "Updating Game Data" steps)

**Interfaces:**
- Consumes: `measureAlternate`, `isAlternateRecipe`, `loadHighs`.
- Produces: `src/recipes/AlternateRecipeMetrics.json` matching `AlternateMetricsFile` with `version: 1`, `targetPerMin: 60`, entries sorted by `recipeId`.

- [ ] **Step 1: Write** `scripts/rankAlternates.ts`: loads HiGHS, measures every recipe where `isAlternateRecipe` is true, writes the file with 2-space JSON, prints counts of measured, no-baseline and unplanned entries to stderr.
- [ ] **Step 2: Add** `"rank-alternates": "tsx scripts/rankAlternates.ts"` to `package.json`.
- [ ] **Step 3: Run** `npm run rank-alternates`. Expected: 110 entries; no-baseline 1 (Automated Miner); unplanned 2 (Charcoal, Biocoal), plus any "made without this recipe" cases, which get listed in the commit message.
- [ ] **Step 4: Document** in `CLAUDE.md`: scripts table row `npm run rank-alternates | Recompute alternate recipe metrics (src/recipes/AlternateRecipeMetrics.json)`, and step "Run `npm run rank-alternates`" after `parse-docs` in "Updating Game Data".
- [ ] **Step 5: Commit** `feat(alternates): generate alternate recipe metrics`.

---

### Task 4: Scoring

**Files:**
- Create: `src/codex/alternates/scoreAlternates.ts`
- Test: `src/codex/alternates/scoreAlternates.test.ts`

**Interfaces:**
- Consumes: Task 1 types; `AllFactoryRecipesMap`, `AllFactoryItemsMap`.
- Produces:
  ```ts
  export const ALTERNATE_SCORE_WEIGHTS = { resources: 0.4, belt: 0.25, power: 0.2, complexity: 0.15 } as const;
  export interface ScoredAlternate {
    entry: AlternateMetricsEntry;
    score: number;                 // 0..100, rounded to integer
    contributions: Record<keyof typeof ALTERNATE_SCORE_WEIGHTS, number>;
    why: string;
  }
  export function metricContribution(baseline: number, alternate: number): number;
  export function scoreAlternate(entry: AlternateMetricsEntry): ScoredAlternate;
  export function rankAlternates(file: AlternateMetricsFile): {
    ranked: ScoredAlternate[];            // score desc, then recipe name
    noBaseline: AlternateMetricsEntry[];
    unplanned: AlternateMetricsEntry[];
  };
  ```

Rules:
- `metricContribution`: both 0 gives 0; baseline 0 and alternate above 0 gives -2; otherwise `clamp(-log2(alternate / baseline), -2, 2)`.
- Complexity: mean of `metricContribution` over `machines`, `recipeIds.length`, and `byproductCount + 1` for each side.
- Why text: the two contributions with the largest absolute value, each as `<label> <sign><pct>%` where pct is `round((ratio - 1) * 100)` and labels are `raw resources`, `belt load`, `power`, `complexity`; then `needs <item>` for raw resources only in the alternate plan, `makes <item>` for byproducts only in the alternate plan, `Needs: <recipe name>` per `requires` id. Joined with `, `. Item and recipe names come from the maps.
- `rankAlternates` skips entries whose `recipeId` is not in `AllFactoryRecipesMap`.

- [ ] **Step 1: Write the failing tests** with hand-built `PlanMetrics` fixtures:
  - `half the cost scores one point`: `metricContribution(10, 5) === 1`.
  - `treats zero in both plans as no change`: `metricContribution(0, 0) === 0`.
  - `clamps a metric that appears only in the alternate`: `metricContribution(0, 7) === -2`.
  - `an identical plan scores 50`: same fixture for both sides gives `score === 50`.
  - `belt-heavy alternate scores below 50 with belt load in the why text`: alternate with 3x belt items, equal otherwise; score < 50, why contains `belt load +200%`.
  - `notes new raw resources and byproducts`: alternate adds water and a byproduct; why contains `needs Water` and `makes <name>`.
  - `skips entries for recipes no longer in the game data`: file with one bogus `recipeId`; `ranked`, `noBaseline`, `unplanned` all empty.
  - `groups entries without a baseline or alternate plan`: one of each ends up in `noBaseline` and `unplanned`.
- [ ] **Step 2: Run** `npx vitest run src/codex/alternates/scoreAlternates.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** per the rules.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** `feat(alternates): score and rank alternates`.

---

### Task 5: Page, route and entry points

**Files:**
- Create: `src/codex/alternates/CodexAlternatesPage.tsx`, `src/codex/alternates/useOwnedAlternates.ts`
- Modify: `src/codex/CodexRoutes.tsx`, `src/codex/CodexPage.tsx` (categories array), `src/codex/recipes/CodexRecipesPage.tsx` (link next to the Alternate filter)
- Test: `src/codex/alternates/useOwnedAlternates.test.ts`

**Interfaces:**
- Consumes: `rankAlternates` (Task 4), `AlternateRecipeMetrics.json` (Task 3), `useStore` for `state.games.games[state.games.selected ?? '']?.allowedRecipes`.
- Produces:
  - `ownedAlternateIds(allowedRecipes: readonly string[] | undefined): Set<string> | null`: `null` when the list is missing or holds no alternate; otherwise the alternates in it.
  - `useOwnedAlternates(): Set<string> | null`: the hook wrapper.
  - `filterRanked(ranked: ScoredAlternate[], query: string, owned: Set<string> | null, ownedOnly: boolean): ScoredAlternate[]`: case-insensitive match on recipe name or product name.
  - Route `alternates` in `CodexRoutes`; card id `alternates`, to `/codex/alternates`, title `Alternate ranking`, description `Alternate recipes ranked by resources, belt load, power and complexity.`, `data-tutorial-id="codex-alternates-card"`.

Page content (layout left to the builder, following Codex pages):
- Title `Alternate recipes, ranked`; search input; `Show only owned` checkbox (`data-tutorial-id="codex-alternates-owned-filter"`) rendered only when `useOwnedAlternates()` is not null.
- Table (`data-tutorial-id="codex-alternates-table"`): rank, recipe name (link to `/codex/recipes/:id`) with `owned` badge and `MAM research` badge when `entry.mam`, product, score, why. Row click expands baseline vs alternate: raw resources, belt items/min, fluids/min, power MW, machines, recipes, byproducts.
- Empty state when the filtered list is empty: `No alternates match.`
- Sections `No other way to make this` (noBaseline) and `Could not be planned` (unplanned, with reason).
- Footnote: `Ranking assumes default game settings. Generated <generatedAt date>.`

- [ ] **Step 1: Write the failing tests**:
  - `returns null when the game has no recipe list`: `ownedAlternateIds(undefined) === null`.
  - `returns null when the list holds only default recipes`: list of two default ids gives `null`.
  - `returns the owned alternates`: list with `Recipe_Alternate_Screw_C` and a default id gives a set of exactly that alternate.
  - `filter returns nothing for an unmatched query`: `filterRanked(ranked, 'zzzz', null, false)` is empty.
  - `owned-only filter keeps only owned rows`: with an owned set of one id, result has length 1.
- [ ] **Step 2: Run** `npx vitest run src/codex/alternates/useOwnedAlternates.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the helpers, hook, page, route, card and recipes-page link.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Verify in the browser:** `npm run dev`, open `/codex/alternates`; table renders sorted by score, Cast Screws scores below 50 with belt load in its why text, search `zzzz` shows `No alternates match.`, card appears on `/codex`.
- [ ] **Step 6: Commit** `feat(codex): add alternate recipe ranking page`.

---

### Task 6: Final checks

- [ ] **Step 1: Run** `npm run lint`, `npm run check-types`, `npm test -- --run`. Expected: no errors (existing warnings unchanged), all tests pass.
- [ ] **Step 2: Fix** anything reported, re-run until clean, commit `chore: fix lint for alternate ranking` if anything changed.
