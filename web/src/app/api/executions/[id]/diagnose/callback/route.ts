import { NextRequest } from 'next/server';
import { and, eq, isNotNull, sql } from 'drizzle-orm';
import { db } from '@/lib/db/connection';
import {
  executionLogs,
  executionPlaybooks,
  submissions,
  diagnosisReports,
  hypotheses,
  changeRequests,
  gapAddendums,
  gapLibraryMatches,
  playbookSteps,
  libraryProcesses,
} from '@/lib/db/schema';
import { diagnoseCallbackPayloadSchema } from '@/lib/schemas/diagnose';
import { apiError } from '@/lib/api/errors';
import { requireCallbackSecret } from '@/lib/api/callback-auth';
import { logAudit } from '@/lib/audit/log';
import { logApiCall } from '@/lib/audit/api-cost';
import { recordTransition, getIdeaContext } from '@/lib/orchestrator/transitions';
import { triggerIterateDecision } from '@/lib/orchestrator/iterate';

// ---------------------------------------------------------------------------
// M6: library execution-evidence upgrade.
//
// When a diagnosis lands for a playbook that used library processes (via
// applied gap matches or step provenance), record the outcome on those
// library entries. A 'working' diagnosis counts as a success and can promote
// candidate → validated → proven; 'not_working' appends evidence only (no
// downgrade). Fire-and-forget — never fails the callback.
// ---------------------------------------------------------------------------
async function upgradeLibraryEvidence(
  playbookId: string,
  diagnosisId: string,
  classification: 'working' | 'not_working',
): Promise<void> {
  const [fromMatches, fromSteps] = await Promise.all([
    db
      .select({ libraryProcessId: gapLibraryMatches.libraryProcessId })
      .from(gapLibraryMatches)
      .where(
        and(
          eq(gapLibraryMatches.appliedPlaybookId, playbookId),
          eq(gapLibraryMatches.status, 'applied'),
        ),
      ),
    db
      .select({ libraryProcessId: playbookSteps.libraryProcessId })
      .from(playbookSteps)
      .where(
        and(
          eq(playbookSteps.playbookId, playbookId),
          isNotNull(playbookSteps.libraryProcessId),
        ),
      ),
  ]);

  const libraryProcessIds = [
    ...new Set(
      [...fromMatches, ...fromSteps]
        .map((r) => r.libraryProcessId)
        .filter((id): id is string => id != null),
    ),
  ];
  if (libraryProcessIds.length === 0) return;

  const evidence = {
    diagnosisId,
    playbookId,
    classification,
    at: new Date().toISOString(),
  };
  const evidenceJson = JSON.stringify([evidence]);

  for (const lpId of libraryProcessIds) {
    const [row] = await db
      .select({
        id: libraryProcesses.id,
        status: libraryProcesses.status,
        timesSucceeded: libraryProcesses.timesSucceeded,
      })
      .from(libraryProcesses)
      .where(eq(libraryProcesses.id, lpId))
      .limit(1);
    if (!row) continue;

    if (classification === 'working') {
      const newSucceeded = row.timesSucceeded + 1;
      let newStatus = row.status;
      if (row.status === 'candidate') {
        newStatus = 'validated';
      } else if (row.status === 'validated' && newSucceeded >= 2) {
        newStatus = 'proven';
      }

      await db
        .update(libraryProcesses)
        .set({
          executionEvidence: sql`${libraryProcesses.executionEvidence} || ${evidenceJson}::jsonb`,
          timesSucceeded: newSucceeded,
          status: newStatus,
          updatedAt: sql`now()`,
        })
        .where(eq(libraryProcesses.id, lpId));

      await logAudit({
        eventType: 'library_evidence_upgrade',
        entityType: 'library_process',
        entityId: lpId,
        stage: 'diagnose',
        actor: 'system',
        oldValue: { status: row.status, timesSucceeded: row.timesSucceeded },
        newValue: { status: newStatus, timesSucceeded: newSucceeded },
        metadata: { diagnosisId, playbookId, classification },
      });
    } else {
      // not_working: append evidence only — no counter change, no downgrade.
      await db
        .update(libraryProcesses)
        .set({
          executionEvidence: sql`${libraryProcesses.executionEvidence} || ${evidenceJson}::jsonb`,
          updatedAt: sql`now()`,
        })
        .where(eq(libraryProcesses.id, lpId));
    }
  }
}

// ---------------------------------------------------------------------------
// POST /api/executions/[id]/diagnose/callback — receive diagnosis results from n8n
// ---------------------------------------------------------------------------
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const authFailure = requireCallbackSecret(req);
  if (authFailure) return authFailure;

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

  // 4.5 Idempotency: one diagnosis per performance report (unique index).
  // A re-delivered callback finds the existing diagnosis and returns it.
  const [existingDiagnosis] = await db
    .select({ id: diagnosisReports.id })
    .from(diagnosisReports)
    .where(eq(diagnosisReports.performanceReportId, payload.performance_report_id))
    .limit(1);
  if (existingDiagnosis) {
    return Response.json({
      ok: true,
      diagnosisReportId: existingDiagnosis.id,
      duplicate: true,
    });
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

  // 6b. M6: library execution-evidence upgrade (fire-and-forget)
  if (
    diagnosisReportId &&
    (payload.classification === 'working' || payload.classification === 'not_working')
  ) {
    upgradeLibraryEvidence(
      execLog.playbookId,
      diagnosisReportId,
      payload.classification,
    ).catch((err: unknown) =>
      console.error('Library evidence upgrade failed:', err),
    );
  }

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
      estimatedCostUsd: payload.metadata.total_cost_usd,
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

  // 11. Auto-trigger ITERATE (best-effort)
  if (submissionId && diagnosisReportId) {
    triggerIterateDecision(submissionId, diagnosisReportId).catch((err) =>
      console.error(`Failed to auto-trigger iterate for submission ${submissionId}:`, err),
    );
  }

  return Response.json({ ok: true, diagnosisReportId });
}
