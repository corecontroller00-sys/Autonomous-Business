import { NextRequest } from 'next/server';
import { eq } from 'drizzle-orm';
import { db } from '@/lib/db/connection';
import {
  executionLogs,
  executionPlaybooks,
  submissions,
  diagnosisReports,
  hypotheses,
  changeRequests,
  gapAddendums,
} from '@/lib/db/schema';
import { diagnoseCallbackPayloadSchema } from '@/lib/schemas/diagnose';
import { apiError } from '@/lib/api/errors';
import { logAudit } from '@/lib/audit/log';
import { logApiCall } from '@/lib/audit/api-cost';
import { recordTransition, getIdeaContext } from '@/lib/orchestrator/transitions';

// ---------------------------------------------------------------------------
// POST /api/executions/[id]/diagnose/callback — receive diagnosis results from n8n
// ---------------------------------------------------------------------------
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;

  // 1. Parse and validate payload
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return apiError('INVALID_BODY', 'Request body must be valid JSON', 400);
  }

  const parsed = diagnoseCallbackPayloadSchema.safeParse(body);
  if (!parsed.success) {
    return apiError('VALIDATION_ERROR', 'Invalid callback payload', 400, {
      issues: parsed.error.issues,
    });
  }

  const payload = parsed.data;

  // 2. Fetch execution log
  const [execLog] = await db
    .select()
    .from(executionLogs)
    .where(eq(executionLogs.id, id))
    .limit(1);

  if (!execLog) return apiError('NOT_FOUND', 'Execution log not found', 404);

  // Verify the payload execution_log_id matches the route param
  if (payload.execution_log_id !== id) {
    return apiError(
      'ID_MISMATCH',
      'execution_log_id in payload does not match route parameter',
      400,
    );
  }

  // 3. Get the playbook for the submission ID
  const [playbook] = await db
    .select()
    .from(executionPlaybooks)
    .where(eq(executionPlaybooks.id, execLog.playbookId))
    .limit(1);

  const submissionId = playbook?.submissionId ?? payload.submission_id;

  // 4. Handle error case
  if (payload.error) {
    if (submissionId) {
      await db
        .update(submissions)
        .set({
          status: 'failed',
          statusReason: payload.error_message ?? 'Diagnosis error',
        })
        .where(eq(submissions.id, submissionId));
    }

    await logAudit({
      eventType: 'diagnosis_failed',
      entityType: 'execution_log',
      entityId: id,
      stage: 'diagnose',
      actor: 'n8n',
      newValue: { status: 'failed' },
      metadata: { errorMessage: payload.error_message },
    });

    return Response.json({ ok: true, status: 'failed' });
  }

  // 5. Get iteration number from context
  const ctx = await getIdeaContext(submissionId);
  const iterationNumber = ctx.iterationNumber || 1;

  // 6. In transaction: insert diagnosis report, hypotheses, change request, gap addendum
  let diagnosisReportId: string | undefined;

  await db.transaction(async (tx) => {
    // Insert diagnosis report
    const [report] = await tx
      .insert(diagnosisReports)
      .values({
        performanceReportId: payload.performance_report_id,
        submissionId,
        iterationNumber,
        classification: payload.classification,
        regressionDetected: payload.regression_detected,
        regressionVsIteration: payload.regression_vs_iteration ?? null,
        recommendation: payload.recommendation,
        abandonCriteriaTriggered: payload.abandon_criteria_triggered ?? null,
        isFinal: payload.is_final,
      })
      .returning({ id: diagnosisReports.id });

    diagnosisReportId = report.id;

    // Insert hypotheses
    for (const hyp of payload.hypotheses) {
      await tx.insert(hypotheses).values({
        diagnosisId: report.id,
        description: hyp.description,
        confidence: String(hyp.confidence),
        testCostUsd: hyp.test_cost_usd != null ? String(hyp.test_cost_usd) : null,
        testTimeHours: hyp.test_time_hours != null ? String(hyp.test_time_hours) : null,
        evidenceFor: hyp.evidence_for,
        evidenceAgainst: hyp.evidence_against,
      });
    }

    // Insert change request if present
    if (payload.change_request) {
      await tx.insert(changeRequests).values({
        diagnosisId: report.id,
        changes: payload.change_request.changes,
      });
    }

    // Insert gap addendum if present
    if (payload.gap_addendum) {
      await tx.insert(gapAddendums).values({
        diagnosisId: report.id,
        gaps: payload.gap_addendum.gaps,
      });
    }
  });

  // 7. Update submission status to 'diagnosed'
  if (submissionId) {
    await db
      .update(submissions)
      .set({ status: 'diagnosed' })
      .where(eq(submissions.id, submissionId));
  }

  // 8. Log API call if metadata present
  if (payload.metadata && submissionId) {
    await logApiCall({
      submissionId,
      stage: 'diagnose',
      serviceName: 'claude_cli',
      operation: 'diagnose',
      modelVersion: payload.metadata.model_version,
      inputTokens: payload.metadata.input_tokens,
      outputTokens: payload.metadata.output_tokens,
      requestDurationMs: payload.metadata.duration_ms,
      success: true,
    });
  }

  // 9. Log audit
  await logAudit({
    eventType: 'diagnosis_completed',
    entityType: 'execution_log',
    entityId: id,
    stage: 'diagnose',
    actor: 'n8n',
    newValue: {
      diagnosisReportId,
      classification: payload.classification,
      recommendation: payload.recommendation,
      regressionDetected: payload.regression_detected,
      isFinal: payload.is_final,
      hypothesesCount: payload.hypotheses.length,
      hasChangeRequest: !!payload.change_request,
      hasGapAddendum: !!payload.gap_addendum,
    },
    metadata: payload.metadata,
  });

  // 10. Record state transition
  if (submissionId) {
    await recordTransition(
      submissionId,
      iterationNumber,
      'DIAGNOSED',
      'monitoring_complete',
      { executionLogId: id, diagnosisReportId },
    );
  }

  // 11. Auto-trigger ITERATE (best-effort; catch if iterate module doesn't exist yet)
  if (submissionId && diagnosisReportId) {
    try {
      const { triggerIterateDecision } = await import('@/lib/orchestrator/iterate');
      await triggerIterateDecision(submissionId, diagnosisReportId);
    } catch {
      console.warn('iterate not available yet; skipping auto-trigger');
    }
  }

  return Response.json({ ok: true, diagnosisReportId });
}
