/** Measurements of one solved plan, per minute at the file's target rate. */
export interface PlanMetrics {
  /** Raw resource item id to amount per minute. */
  resources: Record<string, number>;
  /** Raw resources weighted by world scarcity, as the solver weighs them. */
  scarcityCost: number;
  /** Solid items per minute entering all machines. */
  beltItemsPerMin: number;
  /** Fluid m³ per minute entering all machines. */
  pipeFluidPerMin: number;
  powerMW: number;
  /** Exact (unrounded) building count. */
  machines: number;
  recipeIds: string[];
  byproducts: Record<string, number>;
}

export interface AlternateMetricsEntry {
  recipeId: string;
  productId: string;
  /** Unlocked through MAM research rather than a hard drive. */
  mam: boolean;
  /** Other alternates the plan needed to run at all. */
  requires: string[];
  /** Alternates the default chain needed, such as Compacted Coal for Turbofuel. */
  baselineRequires?: string[];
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
