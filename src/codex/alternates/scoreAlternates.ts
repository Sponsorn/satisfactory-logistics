import type {
  AlternateMetricsEntry,
  AlternateMetricsFile,
  PlanMetrics,
} from '@/recipes/alternates/AlternateMetrics';
import { AllFactoryItemsMap } from '@/recipes/FactoryItem';
import { AllFactoryRecipesMap } from '@/recipes/FactoryRecipe';

export const ALTERNATE_SCORE_WEIGHTS = {
  resources: 0.4,
  belt: 0.25,
  power: 0.2,
  complexity: 0.15,
} as const;

export type ScoreMetric = keyof typeof ALTERNATE_SCORE_WEIGHTS;

const METRIC_LABELS: Record<ScoreMetric, string> = {
  resources: 'raw resources',
  belt: 'belt load',
  power: 'power',
  complexity: 'complexity',
};

export interface ScoredAlternate {
  entry: AlternateMetricsEntry;
  /** 0 to 100; 50 means the same as the default chain. */
  score: number;
  contributions: Record<ScoreMetric, number>;
  why: string;
}

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

/** +1 for half the cost, -1 for double, clamped to [-2, 2]. Lower is better. */
export function metricContribution(
  baseline: number,
  alternate: number,
): number {
  if (baseline === alternate) return 0;
  if (baseline === 0) return -2;
  if (alternate === 0) return 2;
  return clamp(-Math.log2(alternate / baseline), -2, 2);
}

function complexityContribution(base: PlanMetrics, alt: PlanMetrics): number {
  const byproductCount = (p: PlanMetrics) => Object.keys(p.byproducts).length;
  return (
    (metricContribution(base.machines, alt.machines) +
      metricContribution(base.recipeIds.length, alt.recipeIds.length) +
      metricContribution(byproductCount(base) + 1, byproductCount(alt) + 1)) /
    3
  );
}

const itemName = (id: string) => AllFactoryItemsMap[id]?.name ?? id;
const recipeName = (id: string) =>
  (AllFactoryRecipesMap[id]?.name ?? id).replace(/^Alternate:\s*/, '');

const RAW_VALUE: Record<
  Exclude<ScoreMetric, 'complexity'>,
  (p: PlanMetrics) => number
> = {
  resources: p => p.scarcityCost,
  belt: p => p.beltItemsPerMin,
  power: p => p.powerMW,
};

/** Text from the real values, since the score's contribution is clamped. */
function describeChange(
  metric: ScoreMetric,
  contribution: number,
  base: PlanMetrics,
  alt: PlanMetrics,
): string {
  const label = METRIC_LABELS[metric];
  let ratio: number;
  if (metric === 'complexity') {
    // Complexity mixes three counts; its contribution is -log2(ratio).
    ratio = 2 ** -contribution;
  } else {
    const before = RAW_VALUE[metric](base);
    const after = RAW_VALUE[metric](alt);
    if (before === 0) return `${label} new`;
    ratio = after / before;
  }
  const pct = Math.round((ratio - 1) * 100);
  return `${label} ${pct >= 0 ? '+' : ''}${pct}%`;
}

function buildWhy(
  entry: AlternateMetricsEntry,
  contributions: Record<ScoreMetric, number>,
): string {
  const base = entry.baseline!;
  const alt = entry.alternate!;
  const parts = (Object.keys(contributions) as ScoreMetric[])
    .filter(m => contributions[m] !== 0)
    .sort((a, b) => Math.abs(contributions[b]) - Math.abs(contributions[a]))
    .slice(0, 2)
    .map(m => describeChange(m, contributions[m], base, alt));
  for (const id of Object.keys(alt.resources)) {
    if (!(id in base.resources)) parts.push(`needs ${itemName(id)}`);
  }
  for (const id of Object.keys(alt.byproducts)) {
    if (!(id in base.byproducts)) parts.push(`makes ${itemName(id)}`);
  }
  for (const id of entry.requires) parts.push(`Needs: ${recipeName(id)}`);
  for (const id of entry.baselineRequires ?? []) {
    parts.push(`default chain needs: ${recipeName(id)}`);
  }
  return parts.join(', ');
}

/**
 * Scores an entry that has both plans. Belt load gets an allowance of one
 * item per minute per unit of target rate, so a sliver of belt traffic where
 * the default chain has none is not the maximum penalty.
 */
export function scoreAlternate(
  entry: AlternateMetricsEntry,
  targetPerMin = 1,
): ScoredAlternate {
  const base = entry.baseline!;
  const alt = entry.alternate!;
  const contributions: Record<ScoreMetric, number> = {
    resources: metricContribution(base.scarcityCost, alt.scarcityCost),
    belt: metricContribution(
      base.beltItemsPerMin + targetPerMin,
      alt.beltItemsPerMin + targetPerMin,
    ),
    power: metricContribution(base.powerMW, alt.powerMW),
    complexity: complexityContribution(base, alt),
  };
  const weighted = (Object.keys(contributions) as ScoreMetric[]).reduce(
    (sum, m) => sum + ALTERNATE_SCORE_WEIGHTS[m] * contributions[m],
    0,
  );
  return {
    entry,
    score: Math.round(clamp(50 + 25 * weighted, 0, 100)),
    contributions,
    why: buildWhy(entry, contributions),
  };
}

export function rankAlternates(file: AlternateMetricsFile): {
  ranked: ScoredAlternate[];
  noBaseline: AlternateMetricsEntry[];
  unplanned: AlternateMetricsEntry[];
} {
  const known = file.entries.filter(e => AllFactoryRecipesMap[e.recipeId]);
  const unplanned = known.filter(e => !e.alternate);
  const noBaseline = known.filter(e => e.alternate && !e.baseline);
  const ranked = known
    .filter(e => e.alternate && e.baseline)
    .map(e => scoreAlternate(e, file.targetPerMin))
    .sort(
      (a, b) =>
        b.score - a.score ||
        recipeName(a.entry.recipeId).localeCompare(
          recipeName(b.entry.recipeId),
        ),
    );
  return { ranked, noBaseline, unplanned };
}
