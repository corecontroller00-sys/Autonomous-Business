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
