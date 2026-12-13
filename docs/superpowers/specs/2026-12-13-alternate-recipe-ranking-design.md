# Alternate recipe ranking: design

## Intent

Players pick alternates at the MAM and when deciding what to rebuild. Raw-number comparisons miss practical costs: a recipe that looks efficient on paper can be painful to build because it moves huge item counts over belts (Screws are the classic case). Anton wants a ranking that weighs those practical costs, similar to a ranking he saw in an earlier chat, and computed from game data rather than hand-curated.

## Goals

- Rank every alternate recipe in the game data with one score, best first.
- Score from the full production chain, not just the recipe's own inputs, so knock-on effects (an alternate that saves iron but needs extra steel) count.
- Penalise belt-heavy chains generally (high item counts per minute), so Screws, Wire, Quickwire and similar are caught without special cases.
- Explain each score: show what drove it.
- Mark alternates the selected game already owns.

## Non-goals

- Hand-curated tiers (S/A/B/C) or community-list import.
- User-adjustable weights in the first version (the data is stored so sliders can be added later without re-solving).
- Respecting a game's custom recipe or power multipliers; the ranking assumes default game settings.
- Ranking default recipes or non-alternate MAM research recipes.

## Anti-goals

- A ranking that rewards Cast Screws-style chains because they save ore while multiplying belt traffic.
- A page that takes seconds to open.

## Approaches considered

- **A. Precompute metrics with a script, ship JSON, score in the page (chosen).** Instant page, testable, weights can change without re-solving. Must be re-run after a game patch; ignores per-game multipliers.
- **B. Solve in the browser on page open, cache per game.** Follows per-game settings, but adds worker and caching code and a few seconds on first visit.
- **C. Score from the recipe's own inputs and outputs, no solver.** Rejected: blind to downstream effects, which is the point of the ranking.

Anton picked A.

## Constraints

- Solver: the app's own `solveProduction` (HiGHS) from `src/solver/algorithm/solveProduction.tsx`, which already runs under Node (the MCP server uses it). About 12 ms per solve; roughly 2 solves per alternate.
- Game data is generated (`npm run parse-docs`); do not hand-edit `src/recipes/*.json`.
- Repo rules from `CLAUDE.md`: Biome, strict TS, `@/` imports, Vitest, no em dashes in shipped text, `data-tutorial-id` on discoverable UI, tutorial updated if highlighted UI changes.

## Design

### 1. Metrics script

`scripts/rankAlternates.ts`, run with `npm run rank-alternates` (tsx, like the other scripts). Writes `src/recipes/AlternateRecipeMetrics.json`.

For each recipe whose name starts with `Alternate` (110 in current game data, including the 4 unlocked through the MAM: Charcoal, Biocoal, Compacted Coal, Polyester Fabric; those are ranked too and tagged "MAM research" on the page, since they are not hard-drive picks):

- **Product:** the recipe's main product (`products[0]`).
- **Target:** 60 per minute of that product (m³/min for fluids).
- **Base pool:** default recipes (`isDefaultRecipe`) plus every non-alternate MAM research recipe. Without the MAM recipes, Turbofuel, Rocket Fuel, Black Powder, Fabric and others have no path and about 13 alternates would go unscored.
- **Baseline plan:** base pool, objective `minimize_resources`.
- **Alternate plan:** base pool, minus every pool recipe that makes this product, plus this alternate. Removing the pool's recipes for the product forces the solver to use the alternate instead of ignoring it.
- **Required alternates:** if the alternate plan is infeasible because an ingredient is only made by another alternate (Distilled Silica needs Dissolved Silica from Alternate: Quartz Purification), add the alternates that make the missing ingredients and solve again, once. Store the added recipe ids as `requires`; the page shows "Needs: Quartz Purification".
- **If the baseline is infeasible** (the product has no path in the base pool; currently only Automated Miner), store `baseline: null`; the page shows these in a separate unscored group, "No other way to make this".
- **If the alternate plan is still infeasible**, store `alternate: null` with a reason and list it under "Could not be planned". Charcoal and Biocoal land here: Wood and Biomass are hand-gathered, not world resources the solver can draw on (reason: "needs hand-gathered Wood/Biomass").

Per plan, store raw metrics:

- `resources`: raw resource per minute by item id.
- `scarcityCost`: sum over raw resources of `amount / getWorldResourceMax(item, 'weight')`, the same weighting the solver uses (so SAM counts heavily and water barely).
- `beltItemsPerMin`: sum of solid (non-fluid) ingredient items per minute entering all machines.
- `pipeFluidPerMin`: same for fluids, stored for display only.
- `powerMW`: total machine power.
- `machines`: sum of exact (unrounded) building counts.
- `recipeCount`: number of distinct recipes in the plan.
- `byproducts`: byproduct item ids and rates.

The file also stores `generatedAt`, the target rate, and a `version` number for the metric shape.

### 2. Scoring (in the page, pure function)

`src/codex/alternates/scoreAlternates.ts`, unit tested. For each alternate with both plans, compute a ratio per metric (alternate / baseline; lower is better) and combine:

| Metric | Weight |
|---|---|
| Raw resources (`scarcityCost`) | 0.40 |
| Belt load (`beltItemsPerMin`) | 0.25 |
| Power (`powerMW`) | 0.20 |
| Complexity (`machines`, `recipeCount`, byproduct count) | 0.15 |

Each metric contributes `-log2(ratio)` (so half the cost is +1, double is -1), clamped to [-2, 2]. Complexity uses the average of its three parts' log-ratios, treating a byproduct count of 0 vs 0 as ratio 1 and adding 1 to both counts before dividing. The weighted sum maps to a 0 to 100 score where 50 means "same as the default". Mapping: `score = clamp(50 + 25 * weightedSum, 0, 100)`.

The "why" text lists the two biggest metric contributors, e.g. "-35% raw resources, belt load +210%", then adds short notes that the metrics hide, built from the stored per-plan `resources` and `byproducts`:

- "needs X" for each raw resource the alternate plan uses that the baseline does not (e.g. "needs water").
- "makes X" for each byproduct the alternate plan has that the baseline does not.
- "Needs: <recipe>" when `requires` is set.

Weights are the designer's call and live in one exported constant.

### 3. Page

Route `/codex/alternates`, component `src/codex/alternates/CodexAlternatesPage.tsx`, added to `CodexRoutes` and as a card on `CodexPage` (and a link from `CodexRecipesPage` near its Alternate filter).

```
Alternate recipes, ranked                 [ ] Show only owned   [search]
───────────────────────────────────────────────────────────────────────
 #  Recipe                 Makes            Score  Why
 1  Pure Iron Ingot        Iron Ingot        92    -35% raw resources, needs water
 2  Steeled Frame          Modular Frame     88    -40% raw resources, belt load -20%
 …
 61 Cast Screws ✔ owned    Screws            41    belt load +210%
───────────────────────────────────────────────────────────────────────
 No other way to make this:  (unscored list)
 Could not be planned:       (list with reason)
```

- Row click expands a side-by-side of baseline vs alternate: raw resources, belt items/min, fluids/min, power, machines, recipes, byproducts. The recipe name links to the existing recipe detail page.
- "Owned": the recipe id is in the selected game's `allowedRecipes`. The owned marks and the filter show only when that list contains at least one alternate. `allowedRecipes` is often set without a save (legacy migration sets all default recipes, tools-file import, manual edits), and a list with no alternates carries no ownership information. No new field on `Game`.
- Footnote: ranking assumes default game settings and was generated on `generatedAt`.
- `data-tutorial-id`s: `codex-alternates-card`, `codex-alternates-table`, `codex-alternates-owned-filter`.

### 4. Docs and workflow

- Add `rank-alternates` to the scripts table and to "Updating Game Data" in `CLAUDE.md` (run after `parse-docs`).

## Calls made without asking Anton

These came out of a builder review and were settled by the designer:

- MAM research recipes are in the base pool; the 4 MAM-unlocked alternates are ranked and tagged.
- Alternates that need another alternate get it added automatically, shown as "Needs: ...".
- Charcoal and Biocoal show as "Could not be planned" (hand-gathered inputs).
- Owned marks appear only when the game's recipe list includes at least one alternate.
- The "why" text adds "needs X" and "makes X" notes beyond the two biggest metrics.

## Left to the builder

- Exact Mantine components and styling, following the existing Codex pages.
- How the expanded comparison is laid out.
- Test fixtures for the scoring function.
- Whether the tutorial gets a step for the new page (only required if an existing highlighted element changes).
