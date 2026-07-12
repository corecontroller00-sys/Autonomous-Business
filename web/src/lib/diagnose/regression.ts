import { db } from '@/lib/db/connection';
import { diagnosisReports, performanceMetrics } from '@/lib/db/schema';
import { eq, and, desc, lt } from 'drizzle-orm';

// ---------------------------------------------------------------------------
// Regression Detection
// ---------------------------------------------------------------------------

export interface RegressionResult {
  regressionDetected: boolean;
  regressionVsIteration: number | null;
  regressions: Array<{
    metricName: string;
    currentValue: number;
    priorValue: number;
    priorIteration: number;
    percentChange: number;
  }>;
}

export async function detectRegression(
  submissionId: string,
  currentReportId: string,
  currentIteration: number,
): Promise<RegressionResult> {
  // Get current metrics
  const currentMetrics = await db
    .select()
    .from(performanceMetrics)
    .where(eq(performanceMetrics.reportId, currentReportId));

  // Get prior diagnosis reports for this submission
  const priorDiagnoses = await db
    .select()
    .from(diagnosisReports)
    .where(
      and(
        eq(diagnosisReports.submissionId, submissionId),
        lt(diagnosisReports.iterationNumber, currentIteration),
      ),
    )
    .orderBy(desc(diagnosisReports.iterationNumber));

  if (priorDiagnoses.length === 0 || currentMetrics.length === 0) {
    return { regressionDetected: false, regressionVsIteration: null, regressions: [] };
  }

  const regressions: RegressionResult['regressions'] = [];
  let worstRegressionIteration: number | null = null;

  // Compare against the most recent prior iteration only
  const priorDiag = priorDiagnoses[0];
  const priorMetrics = await db
    .select()
    .from(performanceMetrics)
    .where(eq(performanceMetrics.reportId, priorDiag.performanceReportId));

  for (const current of currentMetrics) {
    const prior = priorMetrics.find((m) => m.metricName === current.metricName);
    if (!prior) continue;

    const currentVal = parseFloat(String(current.value));
    const priorVal = parseFloat(String(prior.value));

    if (priorVal === 0) continue;

    const percentChange = ((currentVal - priorVal) / Math.abs(priorVal)) * 100;

    // Regression = current is worse by more than 10%
    if (percentChange < -10) {
      regressions.push({
        metricName: current.metricName,
        currentValue: currentVal,
        priorValue: priorVal,
        priorIteration: priorDiag.iterationNumber,
        percentChange,
      });
      if (!worstRegressionIteration) {
        worstRegressionIteration = priorDiag.iterationNumber;
      }
    }
  }

  return {
    regressionDetected: regressions.length > 0,
    regressionVsIteration: worstRegressionIteration,
    regressions,
  };
}

// ---------------------------------------------------------------------------
// Report Comparison (M7 monitoring cadence)
// ---------------------------------------------------------------------------

export type ReportTrend = 'improving' | 'flat' | 'declining' | 'insufficient_data';

export interface ComparableMetric {
  metricName: string;
  value: number;
}

/**
 * Compare two sets of performance metrics (current vs prior observation).
 * Uses the same >10% threshold shape as detectRegression: a shared metric
 * counts as worsened when it moved more than 10% down, improved when more
 * than 10% up. Declining/improving requires a strict majority of shared
 * metrics; anything else is flat.
 */
export function compareReports(
  current: ComparableMetric[],
  prior: ComparableMetric[],
): ReportTrend {
  let compared = 0;
  let improved = 0;
  let worsened = 0;

  for (const cur of current) {
    const prev = prior.find((m) => m.metricName === cur.metricName);
    if (!prev) continue;

    const priorVal = Number(prev.value);
    const currentVal = Number(cur.value);
    if (!Number.isFinite(priorVal) || !Number.isFinite(currentVal) || priorVal === 0) {
      continue;
    }

    compared++;
    const percentChange = ((currentVal - priorVal) / Math.abs(priorVal)) * 100;
    if (percentChange < -10) worsened++;
    else if (percentChange > 10) improved++;
  }

  if (compared === 0) return 'insufficient_data';
  if (worsened > compared / 2) return 'declining';
  if (improved > compared / 2) return 'improving';
  return 'flat';
}

/**
 * Pure decision: after a MONITOR callback persists a report, should we run
 * DIAGNOSE now or keep observing on the schedule?
 */
export function decideMonitorFollowup(params: {
  schedule: { diagnosePolicy: string; maxObservations: number } | null;
  isFirstReport: boolean;
  classification: string | null;
  trend: ReportTrend;
  observationCount: number;
}): 'diagnose' | 'observe' {
  const { schedule, isFirstReport, classification, trend, observationCount } = params;

  // No schedule, always-diagnose policy, or the first report → legacy behavior
  if (!schedule || schedule.diagnosePolicy === 'always' || isFirstReport) {
    return 'diagnose';
  }

  // Decisive conditions force a diagnosis even on on_decline_or_final
  if (classification === 'working' || classification === 'not_working') return 'diagnose';
  if (trend === 'declining') return 'diagnose';
  if (observationCount >= schedule.maxObservations) return 'diagnose';

  return 'observe';
}

// ---------------------------------------------------------------------------
// Oscillation Detection
// ---------------------------------------------------------------------------

export interface OscillationResult {
  oscillationDetected: boolean;
  pattern: string | null;
}

export async function detectOscillation(submissionId: string): Promise<OscillationResult> {
  // Get last N diagnosis reports
  const recent = await db
    .select({
      iterationNumber: diagnosisReports.iterationNumber,
      recommendation: diagnosisReports.recommendation,
      classification: diagnosisReports.classification,
    })
    .from(diagnosisReports)
    .where(eq(diagnosisReports.submissionId, submissionId))
    .orderBy(desc(diagnosisReports.iterationNumber))
    .limit(4);

  if (recent.length < 3) {
    return { oscillationDetected: false, pattern: null };
  }

  // Check for alternating recommendations (A->B->A pattern)
  const recs = recent.map((r) => r.recommendation);
  if (recs.length >= 3 && recs[0] === recs[2] && recs[0] !== recs[1]) {
    return {
      oscillationDetected: true,
      pattern: `Alternating: ${recs[2]} -> ${recs[1]} -> ${recs[0]}`,
    };
  }

  // Check for declining 3+ iterations
  const classifications = recent.map((r) => r.classification);
  const decliningCount = classifications.filter((c) => c === 'not_working').length;
  if (decliningCount >= 3) {
    return {
      oscillationDetected: true,
      pattern: `Declining for ${decliningCount} consecutive iterations`,
    };
  }

  return { oscillationDetected: false, pattern: null };
}
