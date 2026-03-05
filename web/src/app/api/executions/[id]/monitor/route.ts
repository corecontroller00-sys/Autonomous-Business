import { NextRequest } from 'next/server';
import { eq } from 'drizzle-orm';
import { db } from '@/lib/db/connection';
import { executionLogs, executionPlaybooks, submissions } from '@/lib/db/schema';
import { apiError } from '@/lib/api/errors';
import { logAudit } from '@/lib/audit/log';
import { recordTransition, getIdeaContext } from '@/lib/orchestrator/transitions';
import { triggerMonitorWorkflow } from '@/lib/n8n/trigger-monitor';

// ---------------------------------------------------------------------------
// POST /api/executions/[id]/monitor — trigger monitoring for a completed execution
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

  // 2. Verify status = 'completed'
  if (execLog.status !== 'completed') {
    return apiError(
      'INVALID_STATUS',
      `Execution log status must be 'completed' to start monitoring, got '${execLog.status}'`,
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

  // 4. Update submission status to 'monitoring'
  await db
    .update(submissions)
    .set({ status: 'monitoring' })
    .where(eq(submissions.id, playbook.submissionId));

  // 5. Trigger n8n MONITOR workflow
  const triggered = await triggerMonitorWorkflow({
    executionLogId: id,
    playbookId: playbook.id,
    submissionId: playbook.submissionId,
  });

  // 6. Record state transition
  const ctx = await getIdeaContext(playbook.submissionId);
  await recordTransition(
    playbook.submissionId,
    ctx.iterationNumber,
    'MONITORING',
    'execution_complete',
    { executionLogId: id, playbookId: playbook.id },
  );

  // 7. Log audit
  await logAudit({
    eventType: 'monitoring_started',
    entityType: 'execution_log',
    entityId: id,
    stage: 'monitor',
    actor: 'user',
    newValue: {
      playbookId: playbook.id,
      submissionId: playbook.submissionId,
      status: 'monitoring',
    },
    metadata: { n8nTriggered: triggered },
  });

  return Response.json({
    executionLogId: id,
    status: 'monitoring',
    n8nTriggered: triggered,
  });
}
