import { db } from '@/lib/db/connection';
import { diagnosisReports, approvalGates } from '@/lib/db/schema';
import { eq, and, gt } from 'drizzle-orm';
import { evaluateTransition } from './state-machine';
import { recordTransition, getIdeaContext, getCurrentState, createApprovalGate } from './transitions';
import { detectOscillation } from '@/lib/diagnose/regression';

/**
 * Evaluate the latest diagnosis and determine the next action.
 * Called automatically after diagnosis completes.
 */
export async function triggerIterateDecision(
  submissionId: string,
  diagnosisReportId: string,
): Promise<{ action: string; gateId?: string }> {
  // 0. Idempotency: if a pending gate already exists for this submission,
  // don't stack another one (scheduled re-monitoring can re-enter here).
  const [pendingGate] = await db
    .select({ id: approvalGates.id })
    .from(approvalGates)
    .where(
      and(
        eq(approvalGates.submissionId, submissionId),
        eq(approvalGates.status, 'pending'),
        gt(approvalGates.expiresAt, new Date()),
      ),
    )
    .limit(1);

  if (pendingGate) {
    return { action: 'skipped_pending_gate', gateId: pendingGate.id };
  }

  // 1. Fetch the diagnosis report
  const [report] = await db
    .select()
    .from(diagnosisReports)
    .where(eq(diagnosisReports.id, diagnosisReportId))
    .limit(1);

  if (!report) {
    throw new Error(`Diagnosis report not found: ${diagnosisReportId}`);
  }

  // 2. Get current state and context
  const currentStateInfo = await getCurrentState(submissionId);
  const ctx = await getIdeaContext(submissionId);

  if (!currentStateInfo) {
    throw new Error(`No state found for submission: ${submissionId}`);
  }

  // 3. Check oscillation
  const oscillation = await detectOscillation(submissionId);

  // 4. Map diagnosis recommendation to transition trigger
  let trigger: 'tweak_approved' | 'pivot_approved' | 'research_recommended' | 'abandon_confirmed' | 'success_confirmed';

  if (report.isFinal && report.classification === 'working') {
    trigger = 'success_confirmed';
  } else if (report.recommendation === 'abandon' || report.abandonCriteriaTriggered || oscillation.oscillationDetected) {
    trigger = 'abandon_confirmed';
  } else if (report.recommendation === 'research') {
    trigger = 'research_recommended';
  } else if (report.recommendation === 'pivot') {
    trigger = 'pivot_approved';
  } else {
    // 'tweak' or default
    trigger = 'tweak_approved';
  }

  // 5. Evaluate the transition
  const result = evaluateTransition(currentStateInfo.state, trigger, ctx);

  // 6. Handle the result
  if (trigger === 'abandon_confirmed') {
    // Create an abandon confirmation gate — don't auto-abandon
    const gateId = await createApprovalGate(submissionId, 'abandon_confirmation', {
      what: 'Abandon this business idea test',
      why: oscillation.oscillationDetected
        ? `Oscillation detected: ${oscillation.pattern}`
        : report.abandonCriteriaTriggered
          ? `Abandon criteria triggered: ${report.abandonCriteriaTriggered}`
          : `Diagnosis recommends abandoning: ${report.classification}`,
      diagnosisReportId,
      classification: report.classification,
      recommendation: report.recommendation,
      iterationNumber: report.iterationNumber,
      cumulativeSpendUsd: ctx.cumulativeSpendUsd,
    });

    return { action: 'await_abandon_confirmation', gateId };
  }

  if (trigger === 'success_confirmed') {
    // Create success confirmation gate
    const gateId = await createApprovalGate(submissionId, 'abandon_confirmation', {
      what: 'Confirm this business idea test succeeded',
      why: `Classification: ${report.classification}, marked as final`,
      diagnosisReportId,
      classification: report.classification,
      iterationNumber: report.iterationNumber,
    });

    return { action: 'await_success_confirmation', gateId };
  }

  if (trigger === 'tweak_approved' || trigger === 'pivot_approved') {
    // Create iteration continuation gate — human must approve
    const gateId = await createApprovalGate(submissionId, 'iteration_continuation', {
      what: `Continue with ${report.recommendation} for next iteration`,
      why: `Current classification: ${report.classification}`,
      diagnosisReportId,
      classification: report.classification,
      recommendation: report.recommendation,
      nextIteration: ctx.iterationNumber + 1,
      cumulativeSpendUsd: ctx.cumulativeSpendUsd,
      budgetCapUsd: ctx.budgetCapUsd,
      budgetRemaining: ctx.budgetCapUsd - ctx.cumulativeSpendUsd,
    });

    return { action: 'await_iteration_approval', gateId };
  }

  if (trigger === 'research_recommended') {
    // Auto-advance to research — no gate needed
    await recordTransition(
      submissionId,
      ctx.iterationNumber,
      result.nextState,
      trigger,
      { diagnosisReportId },
    );

    return { action: 'trigger_research' };
  }

  return { action: result.action };
}
