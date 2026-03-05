import { NextRequest } from 'next/server';
import { eq } from 'drizzle-orm';
import { db } from '@/lib/db/connection';
import {
  executionLogs,
  executionPlaybooks,
  submissions,
  performanceReports,
  performanceMetrics,
  qualitativeSignals,
  slowBurnIndicators,
} from '@/lib/db/schema';
import { monitorCallbackPayloadSchema } from '@/lib/schemas/monitor';
import { apiError } from '@/lib/api/errors';
import { logAudit } from '@/lib/audit/log';
import { logApiCall } from '@/lib/audit/api-cost';
import { recordTransition, getIdeaContext } from '@/lib/orchestrator/transitions';

// ---------------------------------------------------------------------------
// POST /api/executions/[id]/monitor/callback — receive monitoring results from n8n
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

  // 10. Auto-trigger DIAGNOSE (best-effort; catch if trigger-diagnose doesn't exist yet)
  if (submissionId && reportId) {
    try {
      // @ts-expect-error -- trigger-diagnose.ts will be created in DIAGNOSE phase
      const { triggerDiagnoseWorkflow } = await import('@/lib/n8n/trigger-diagnose');
      await triggerDiagnoseWorkflow({
        submissionId,
        performanceReportId: reportId,
        executionLogId: id,
      });
    } catch {
      // trigger-diagnose.ts not yet created — will be added in DIAGNOSE phase
      console.warn('trigger-diagnose not available yet; skipping auto-trigger');
    }
  }

  return Response.json({ ok: true, reportId });
}
