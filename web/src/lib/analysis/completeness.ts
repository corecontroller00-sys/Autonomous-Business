/**
 * Post-research completeness scoring.
 *
 * The original ANALYZE completeness score (gap_reports.completeness_score) is
 * never mutated — this module computes a *derived* "effective" completeness
 * that credits the original score for gaps that research (or the process
 * library) has since closed:
 *
 *   effective = original + (1 - original) * closedCredit / totalWeight
 *
 * where each gap is weighted by its severity (1-5), totalWeight is the sum of
 * severity over all the process's gaps, and closedCredit sums
 * severity * factor per gap, with factor determined by gap status:
 *
 *   researched            → 1.0
 *   partially_researched  → 0.5
 *   resolved              → 1.0
 *   resolved_by_library   → 1.0
 *   anything else         → 0
 */

export interface GapForCompleteness {
  severity: number;
  status: string;
}

const STATUS_CREDIT_FACTOR: Record<string, number> = {
  researched: 1.0,
  partially_researched: 0.5,
  resolved: 1.0,
  resolved_by_library: 1.0,
};

/** Credit factor for a single gap status (0 when the gap is still open). */
export function gapCreditFactor(status: string): number {
  return STATUS_CREDIT_FACTOR[status] ?? 0;
}

function clamp01(n: number): number {
  return Math.min(1, Math.max(0, n));
}

/**
 * Compute the post-research effective completeness for a process.
 *
 * Returns `null` when no gap has earned any research credit yet (all gaps
 * still open / unresolvable / requires_experimentation, or the process has no
 * gaps at all) — so pre-research UI renders exactly as before. Otherwise
 * returns the effective score clamped to [0, 1] and rounded to 2 decimals.
 */
export function computePostResearchCompleteness(
  original: number,
  gaps: GapForCompleteness[],
): number | null {
  const base = clamp01(original);
  const totalWeight = gaps.reduce((sum, g) => sum + g.severity, 0);
  if (totalWeight <= 0) return null;

  const closedCredit = gaps.reduce(
    (sum, g) => sum + g.severity * gapCreditFactor(g.status),
    0,
  );
  if (closedCredit <= 0) return null;

  const effective = base + (1 - base) * (closedCredit / totalWeight);
  return Math.round(clamp01(effective) * 100) / 100;
}
