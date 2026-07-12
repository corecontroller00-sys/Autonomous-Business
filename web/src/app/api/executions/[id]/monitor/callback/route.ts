import { NextRequest } from 'next/server';
import { eq, and, ne } from 'drizzle-orm';
import { db } from '@/lib/db/connection';
import {
  executionLogs,
  executionPlaybooks,
  submissions,
  performanceReports,
  performanceMetrics,
  qualitativeSignals,
  slowBurnIndicators,
  monitoringSchedules,
} from '@/lib/db/schema';
import {
  compareReports,
  decideMonitorFollowup,
  type ReportTrend,
} from '@/lib/diagnose/regression';
import { monitorCallbackPayloadSchema } from '@/lib/schemas/monitor';
import { apiError } from '@/lib/api/errors';
import { requireCallbackSecret } from '@/lib/api/callback-auth';
import { logAudit } from '@/lib/audit/log';
import { logApiCall } from '@/lib/audit/api-cost';
import { recordTransition, getIdeaContext } from '@/lib/orchestrator/transitions';
import { triggerDiagnoseWorkflow } from '@/lib/n8n/trigger-diagnose';

// ---------------------------------------------------------------------------
// POST /api/executions/[id]/monitor/callback — receive monitoring results from n8n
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

  const parsed = monitorCallbackPayloadSchema.safeParse(body);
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

  const submissionId = playbook?.submissionId;

  // 4. Handle error case
  if (payload.error) {
    if (submissionId) {
      await db
        .update(submissions)
        .set({
          status: 'failed',
          statusReason: payload.error_message ?? 'Monitoring error',
        })
        .where(eq(submissions.id, submissionId));
    }

    await logAudit({
      eventType: 'monitoring_failed',
      entityType: 'execution_log',
      entityId: id,
      stage: 'monitor',
      actor: 'n8n',
      newValue: { status: 'failed' },
      metadata: { errorMessage: payload.error_message },
    });

    return Response.json({ ok: true, status: 'failed' });
  }

  // 4.5 Idempotency: a re-delivered callback carries the same run_id — the
  // report for that run already exists, so don't insert a duplicate.
  const runId = payload.run_id ?? null;
  if (runId) {
    const [existing] = await db
      .select({ id: performanceReports.id })
      .from(performanceReports)
      .where(eq(performanceReports.runId, runId))
      .limit(1);
    if (existing) {
      return Response.json({ ok: true, reportId: existing.id, duplicate: true });
    }
  }

  // 5. In transaction: insert performance report, metrics, signals, indicators
  let reportId: string | undefined;

  await db.transaction(async (tx) => {
    // Insert performance report
    const [report] = await tx
      .insert(performanceReports)
      .values({
        executionLogId: id,
        observationWindow: payload.observation_window,
        dataCompleteness: payload.data_completeness,
        classification: payload.classification,
        runId,
      })
      .returning({ id: performanceReports.id });

    reportId = report.id;

    // Insert quantitative metrics
    for (const metric of payload.quantitative_metrics) {
      await tx.insert(performanceMetrics).values({
        reportId: report.id,
        metricName: metric.metric_name,
        value: String(metric.value),
        expectedValue: metric.expected_value != null ? String(metric.expected_value) : null,
        unit: metric.unit,
        sampleSize: metric.sample_size,
        statisticallySignificant: metric.statistically_significant,
      });
    }

    // Insert qualitative signals
    for (const signal of payload.qualitative_signals) {
      await tx.insert(qualitativeSignals).values({
        reportId: report.id,
        source: signal.source,
        content: signal.content,
        sentiment: signal.sentiment,
        objectionType: signal.objection_type ?? null,
      });
    }

    // Insert slow burn indicators
    for (const indicator of payload.slow_burn_indicators) {
      await tx.insert(slowBurnIndicators).values({
        reportId: report.id,
        indicatorName: indicator.indicator_name,
        currentValue: String(indicator.current_value),
        previousValue: indicator.previous_value != null ? String(indicator.previous_value) : null,
        trend: indicator.trend,
      });
    }
  });

  // 5.5 Monitoring cadence (M7): decide whether this report should trigger
  // DIAGNOSE now or is just a scheduled observation we record and keep watching.
  const [schedule] = await db
    .select()
    .from(monitoringSchedules)
    .where(eq(monitoringSchedules.executionLogId, id))
    .limit(1);

  // Is this the first report for the execution log? (excluding the one we just inserted)
  const [priorReport] = await db
    .select({ id: performanceReports.id })
    .from(performanceReports)
    .where(
      and(
        eq(performanceReports.executionLogId, id),
        ne(performanceReports.id, reportId!),
      ),
    )
    .limit(1);
  const isFirstReport = !priorReport;

  // Trend vs the previous scheduled observation (lastReportId before overwrite)
  let trend: ReportTrend = 'insufficient_data';
  if (schedule?.lastReportId) {
    const priorMetrics = await db
      .select({
        metricName: performanceMetrics.metricName,
        value: performanceMetrics.value,
      })
      .from(performanceMetrics)
      .where(eq(performanceMetrics.reportId, schedule.lastReportId));

    trend = compareReports(
      payload.quantitative_metrics.map((m) => ({
        metricName: m.metric_name,
        value: Number(m.value),
      })),
      priorMetrics.map((m) => ({ metricName: m.metricName, value: Number(m.value) })),
    );
  }

  const followup = decideMonitorFollowup({
    schedule: schedule ?? null,
    isFirstReport,
    classification: payload.classification ?? null,
    trend,
    observationCount: schedule?.observationCount ?? 0,
  });

  // Point the schedule at the newest report either way
  if (schedule && reportId) {
    await db
      .update(monitoringSchedules)
      .set({ lastReportId: reportId })
      .where(eq(monitoringSchedules.id, schedule.id));
  }

  if (followup === 'observe') {
    // Scheduled observation: stay in MONITORING, no diagnose trigger.
    if (submissionId) {
      await db
        .update(submissions)
        .set({ status: 'monitoring' })
        .where(eq(submissions.id, submissionId));

      const ctx = await getIdeaContext(submissionId);
      await recordTransition(
        submissionId,
        ctx.iterationNumber,
        'MONITORING',
        'extend_observation',
        { executionLogId: id, reportId, trend },
      );
    }

    if (payload.metadata && submissionId) {
      await logApiCall({
        submissionId,
        stage: 'monitor',
        serviceName: 'claude_cli',
        operation: 'monitor',
        modelVersion: payload.metadata.model_version,
        inputTokens: payload.metadata.input_tokens,
        outputTokens: payload.metadata.output_tokens,
        requestDurationMs: payload.metadata.duration_ms,
        estimatedCostUsd: payload.metadata.total_cost_usd,
        success: true,
      });
    }

    await logAudit({
      eventType: 'observation_recorded',
      entityType: 'execution_log',
      entityId: id,
      stage: 'monitor',
      actor: 'n8n',
      newValue: {
        reportId,
        classification: payload.classification,
        trend,
        observationCount: schedule?.observationCount ?? 0,
      },
      metadata: payload.metadata,
    });

    return Response.json({ ok: true, reportId, followup: 'observe', trend });
  }

  // 6. Update submission status to 'diagnosed' (ready for diagnosis)
  if (submissionId) {
    await db
      .update(submissions)
      .set({ status: 'diagnosed' })
      .where(eq(submissions.id, submissionId));
  }

  // 7. Log API call if metadata present
  if (payload.metadata && submissionId) {
    await logApiCall({
      submissionId,
      stage: 'monitor',
      serviceName: 'claude_cli',
      operation: 'monitor',
      modelVersion: payload.metadata.model_version,
      inputTokens: payload.metadata.input_tokens,
      outputTokens: payload.metadata.output_tokens,
      requestDurationMs: payload.metadata.duration_ms,
      estimatedCostUsd: payload.metadata.total_cost_usd,
      success: true,
    });
  }

  // 8. Log audit
  await logAudit({
    eventType: 'monitoring_completed',
    entityType: 'execution_log',
    entityId: id,
    stage: 'monitor',
    actor: 'n8n',
    newValue: {
      reportId,
      classification: payload.classification,
      dataCompleteness: payload.data_completeness,
      metricsCount: payload.quantitative_metrics.length,
      signalsCount: payload.qualitative_signals.length,
      indicatorsCount: payload.slow_burn_indicators.length,
    },
    metadata: payload.metadata,
  });

  // 9. Record state transition
  if (submissionId) {
    const ctx = await getIdeaContext(submissionId);
    await recordTransition(
      submissionId,
      ctx.iterationNumber,
      'DIAGNOSED',
      'monitoring_complete',
      { executionLogId: id, reportId },
    );
  }

  // 10. Auto-trigger DIAGNOSE
  if (submissionId && reportId) {
    triggerDiagnoseWorkflow({
      submissionId,
      performanceReportId: reportId,
      executionLogId: id,
    }).catch((err) =>
      console.error(`Failed to auto-trigger diagnose for execution ${id}:`, err),
    );
  }

  return Response.json({ ok: true, reportId });
}
