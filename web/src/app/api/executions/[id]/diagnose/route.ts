import { NextRequest } from 'next/server';
import { eq, asc } from 'drizzle-orm';
import { db } from '@/lib/db/connection';
import {
  executionLogs,
  executionPlaybooks,
  submissions,
  performanceReports,
  diagnosisReports,
  hypotheses,
  changeRequests,
  gapAddendums,
} from '@/lib/db/schema';
import { apiError } from '@/lib/api/errors';
import { logAudit } from '@/lib/audit/log';
import { recordTransition, getIdeaContext } from '@/lib/orchestrator/transitions';
import { triggerDiagnoseWorkflow } from '@/lib/n8n/trigger-diagnose';

// ---------------------------------------------------------------------------
// POST /api/executions/[id]/diagnose — trigger diagnosis for a monitored execution
// ---------------------------------------------------------------------------
export async function POST(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;

  // 1. Fetch execution log
  const [execLog] = await db
    .select()
    .from(executionLogs)
    .where(eq(executionLogs.id, id))
    .limit(1);

  if (!execLog) return apiError('NOT_FOUND', 'Execution log not found', 404);

  // 2. Verify a performance report exists for this execution
  const [perfReport] = await db
    .select()
    .from(performanceReports)
    .where(eq(performanceReports.executionLogId, id))
    .limit(1);

  if (!perfReport) {
    return apiError(
      'MISSING_REPORT',
      'No performance report found for this execution log. Run monitoring first.',
      409,
    );
  }

  // 3. Get playbook and submission IDs
  const [playbook] = await db
    .select()
    .from(executionPlaybooks)
    .where(eq(executionPlaybooks.id, execLog.playbookId))
    .limit(1);

  if (!playbook) return apiError('NOT_FOUND', 'Playbook not found for execution log', 404);
  if (!playbook.submissionId) return apiError('MISSING_SUBMISSION', 'Playbook has no linked submission', 400);

  // 4. Update submission status to 'diagnosed' (diagnosing)
  await db
    .update(submissions)
    .set({ status: 'diagnosed' })
    .where(eq(submissions.id, playbook.submissionId));

  // 5. Trigger n8n DIAGNOSE workflow
  const triggered = await triggerDiagnoseWorkflow({
    submissionId: playbook.submissionId,
    performanceReportId: perfReport.id,
    executionLogId: id,
  });

  // 6. Record state transition
  const ctx = await getIdeaContext(playbook.submissionId);
  await recordTransition(
    playbook.submissionId,
    ctx.iterationNumber,
    'DIAGNOSED',
    'monitoring_complete',
    { executionLogId: id, performanceReportId: perfReport.id },
  );

  // 7. Log audit
  await logAudit({
    eventType: 'diagnosis_started',
    entityType: 'execution_log',
    entityId: id,
    stage: 'diagnose',
    actor: 'user',
    newValue: {
      performanceReportId: perfReport.id,
      submissionId: playbook.submissionId,
      status: 'diagnosed',
    },
    metadata: { n8nTriggered: triggered },
  });

  return Response.json({
    executionLogId: id,
    performanceReportId: perfReport.id,
    status: 'diagnosed',
    n8nTriggered: triggered,
  });
}

// ---------------------------------------------------------------------------
// GET /api/executions/[id]/diagnose — get diagnosis reports for an execution
// ---------------------------------------------------------------------------
export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;

  // 1. Verify execution log exists
  const [execLog] = await db
    .select()
    .from(executionLogs)
    .where(eq(executionLogs.id, id))
    .limit(1);

  if (!execLog) return apiError('NOT_FOUND', 'Execution log not found', 404);

  // 2. Get performance reports for this execution
  const perfReports = await db
    .select()
    .from(performanceReports)
    .where(eq(performanceReports.executionLogId, id));

  if (perfReports.length === 0) {
    return Response.json([]);
  }

  const perfReportIds = perfReports.map((r) => r.id);

  // 3. Fetch all diagnosis reports linked to these performance reports
  const reports = await db
    .select()
    .from(diagnosisReports)
    .where(eq(diagnosisReports.performanceReportId, perfReportIds[0]))
    .orderBy(asc(diagnosisReports.createdAt));

  // For multiple performance reports, query for all
  if (perfReportIds.length > 1) {
    for (let i = 1; i < perfReportIds.length; i++) {
      const more = await db
        .select()
        .from(diagnosisReports)
        .where(eq(diagnosisReports.performanceReportId, perfReportIds[i]))
        .orderBy(asc(diagnosisReports.createdAt));
      reports.push(...more);
    }
  }

  if (reports.length === 0) {
    return Response.json([]);
  }

  // 4. Enrich each report with hypotheses, change requests, gap addendums
  const enrichedReports = await Promise.all(
    reports.map(async (report) => {
      const [hyps, crs, addendums] = await Promise.all([
        db
          .select()
          .from(hypotheses)
          .where(eq(hypotheses.diagnosisId, report.id)),
        db
          .select()
          .from(changeRequests)
          .where(eq(changeRequests.diagnosisId, report.id)),
        db
          .select()
          .from(gapAddendums)
          .where(eq(gapAddendums.diagnosisId, report.id)),
      ]);

      return {
        ...report,
        hypotheses: hyps,
        changeRequests: crs,
        gapAddendums: addendums,
      };
    }),
  );

  return Response.json(enrichedReports);
}
