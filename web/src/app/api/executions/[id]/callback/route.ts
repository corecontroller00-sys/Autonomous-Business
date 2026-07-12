import { NextRequest } from 'next/server';
import { eq, sql } from 'drizzle-orm';
import { db } from '@/lib/db/connection';
import {
  executionLogs,
  executionActions,
  executionPlaybooks,
  submissions,
} from '@/lib/db/schema';
import { executeCallbackPayloadSchema } from '@/lib/schemas/execute';
import { apiError } from '@/lib/api/errors';
import { requireCallbackSecret } from '@/lib/api/callback-auth';
import { logAudit } from '@/lib/audit/log';
import { logApiCall } from '@/lib/audit/api-cost';
import { recordTransition, getIdeaContext } from '@/lib/orchestrator/transitions';

// ---------------------------------------------------------------------------
// POST /api/executions/[id]/callback — receive action results from n8n
// Can be called multiple times (once per step or batch).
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

  const parsed = executeCallbackPayloadSchema.safeParse(body);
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

  if (execLog.status !== 'running') {
    return apiError(
      'INVALID_STATUS',
      `Execution log status must be 'running', got '${execLog.status}'`,
      409,
    );
  }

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
    await db
      .update(executionLogs)
      .set({
        status: 'failed',
        completedAt: new Date(),
      })
      .where(eq(executionLogs.id, id));

    if (submissionId) {
      await db
        .update(submissions)
        .set({ status: 'failed', statusReason: payload.error_message ?? 'Execution error' })
        .where(eq(submissions.id, submissionId));
    }

    await logAudit({
      eventType: 'execution_failed',
      entityType: 'execution_log',
      entityId: id,
      stage: 'execute',
      actor: 'n8n',
      oldValue: { status: 'running' },
      newValue: { status: 'failed' },
      metadata: { errorMessage: payload.error_message },
    });

    return Response.json({ ok: true, status: 'failed' });
  }

  // 5. In transaction: insert actions and update spend
  await db.transaction(async (tx) => {
    // Insert each action
    for (const action of payload.actions) {
      await tx.insert(executionActions).values({
        executionLogId: id,
        stepId: action.step_id,
        actionTaken: action.action_taken,
        parameters: action.parameters ?? null,
        artifacts: action.artifacts,
        result: action.result,
        errorDetail: action.error_detail ?? null,
        costUsd: String(action.cost_usd),
        durationSeconds: action.duration_seconds ?? null,
        piiHandled: action.pii_handled,
        budgetAuthorizationId: action.budget_authorization_id ?? null,
      });
    }

    // Accumulate totalSpendUsd
    await tx
      .update(executionLogs)
      .set({
        totalSpendUsd: sql`COALESCE(${executionLogs.totalSpendUsd}, 0) + ${String(payload.total_spend_usd)}`,
      })
      .where(eq(executionLogs.id, id));

    // If completed: finalize
    if (payload.completed) {
      // Re-read the accumulated spend to store as cumulative
      const [updated] = await tx
        .select({ totalSpendUsd: executionLogs.totalSpendUsd })
        .from(executionLogs)
        .where(eq(executionLogs.id, id))
        .limit(1);

      await tx
        .update(executionLogs)
        .set({
          status: 'completed',
          completedAt: new Date(),
          cumulativeSpendUsd: updated?.totalSpendUsd ?? '0',
        })
        .where(eq(executionLogs.id, id));
    }
  });

  // 6. If completed: advance pipeline to MONITORING
  if (payload.completed && submissionId) {
    await db
      .update(submissions)
      .set({ status: 'monitoring' })
      .where(eq(submissions.id, submissionId));

    const ctx = await getIdeaContext(submissionId);
    await recordTransition(
      submissionId,
      ctx.iterationNumber,
      'MONITORING',
      'execution_complete',
      { executionLogId: id, playbookId: execLog.playbookId },
    );

    // Auto-trigger MONITOR workflow
    try {
      const { triggerMonitorWorkflow } = await import('@/lib/n8n/trigger-monitor');
      await triggerMonitorWorkflow({
        executionLogId: id,
        playbookId: execLog.playbookId,
        submissionId,
      });
    } catch {
      console.warn('Failed to auto-trigger monitor workflow; can be triggered manually');
    }
  }

  // 6.5 Log API call cost (was missing entirely — EXECUTE cost was never captured)
  if (payload.metadata && submissionId) {
    await logApiCall({
      submissionId,
      stage: 'execute',
      serviceName: 'claude_cli',
      operation: 'execute',
      modelVersion: payload.metadata.model_version,
      inputTokens: payload.metadata.input_tokens,
      outputTokens: payload.metadata.output_tokens,
      requestDurationMs: payload.metadata.duration_ms,
      estimatedCostUsd: payload.metadata.total_cost_usd,
      success: true,
    });
  }

  // 7. Log audit
  await logAudit({
    eventType: payload.completed ? 'execution_completed' : 'execution_progress',
    entityType: 'execution_log',
    entityId: id,
    stage: 'execute',
    actor: 'n8n',
    newValue: {
      actionsCount: payload.actions.length,
      totalSpendUsd: payload.total_spend_usd,
      completed: payload.completed,
    },
    metadata: payload.metadata,
  });

  return Response.json({
    ok: true,
    status: payload.completed ? 'completed' : 'running',
    actionsRecorded: payload.actions.length,
  });
}
