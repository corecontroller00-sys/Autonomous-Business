import { NextRequest } from 'next/server';
import { eq, desc } from 'drizzle-orm';
import { db } from '@/lib/db/connection';
import { executionPlaybooks, executionLogs, submissions } from '@/lib/db/schema';
import { apiError } from '@/lib/api/errors';
import { logAudit } from '@/lib/audit/log';
import { checkBudget } from '@/lib/budget/controller';
import { recordTransition, getIdeaContext } from '@/lib/orchestrator/transitions';
import { triggerExecuteWorkflow } from '@/lib/n8n/trigger-execute';

// ---------------------------------------------------------------------------
// POST /api/playbooks/[id]/execute — start execution of an approved playbook
// ---------------------------------------------------------------------------
export async function POST(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;

  // 1. Fetch playbook
  const [playbook] = await db
    .select()
    .from(executionPlaybooks)
    .where(eq(executionPlaybooks.id, id))
    .limit(1);

  if (!playbook) return apiError('NOT_FOUND', 'Playbook not found', 404);

  // 2. Verify status = 'approved'
  if (playbook.status !== 'approved') {
    return apiError(
      'INVALID_STATUS',
      `Playbook status must be 'approved' to execute, got '${playbook.status}'`,
      409,
    );
  }

  if (!playbook.submissionId) {
    return apiError('MISSING_SUBMISSION', 'Playbook has no linked submission', 400);
  }

  // 3. Check budget exists (requestedAmount=0 just verifies cap is set)
  const budgetCheck = await checkBudget(id, 0);
  if (!budgetCheck.authorized) {
    return apiError('BUDGET_CHECK_FAILED', budgetCheck.reason ?? 'Budget check failed', 400);
  }

  // 4. Determine iteration number from latest execution log for this playbook
  const latestLog = await db
    .select({ iterationNumber: executionLogs.iterationNumber })
    .from(executionLogs)
    .where(eq(executionLogs.playbookId, id))
    .orderBy(desc(executionLogs.iterationNumber))
    .limit(1);

  const iterationNumber = latestLog.length > 0 ? latestLog[0].iterationNumber + 1 : 1;

  // 5. Create execution log row
  const [execLog] = await db
    .insert(executionLogs)
    .values({
      playbookId: id,
      iterationNumber,
      status: 'running',
    })
    .returning();

  // 5.5 Arm interval monitoring (M7). The gate-approval path does this in
  // gate-response.ts; this direct-execute shortcut must arm it too or the
  // execution never gets re-observed.
  try {
    const { monitoringSchedules } = await import('@/lib/db/schema');
    const { getSetting } = await import('@/lib/scheduler/settings');
    const intervalHours = Number(await getSetting<number>('monitor_interval_hours_default', 24));
    await db
      .insert(monitoringSchedules)
      .values({
        submissionId: playbook.submissionId,
        executionLogId: execLog.id,
        intervalHours,
        nextRunAt: new Date(Date.now() + intervalHours * 3600_000),
        diagnosePolicy: 'on_decline_or_final',
      })
      .onConflictDoNothing({ target: monitoringSchedules.executionLogId });
  } catch (err) {
    console.error('Failed to arm monitoring schedule for direct execute:', err);
  }

  // 6. Update submission status to 'executing'
  await db
    .update(submissions)
    .set({ status: 'executing' })
    .where(eq(submissions.id, playbook.submissionId));

  // 7. Trigger n8n EXECUTE workflow
  const triggered = await triggerExecuteWorkflow({
    executionLogId: execLog.id,
    playbookId: id,
    submissionId: playbook.submissionId,
  });

  // 8. Record state transition
  const ctx = await getIdeaContext(playbook.submissionId);
  await recordTransition(
    playbook.submissionId,
    ctx.iterationNumber || iterationNumber,
    'EXECUTING',
    'playbook_approved',
    { playbookId: id, executionLogId: execLog.id },
  );

  // 9. Log audit
  await logAudit({
    eventType: 'execution_started',
    entityType: 'execution_log',
    entityId: execLog.id,
    stage: 'execute',
    actor: 'user',
    newValue: {
      playbookId: id,
      submissionId: playbook.submissionId,
      iterationNumber,
      status: 'running',
    },
    metadata: { n8nTriggered: triggered },
  });

  return Response.json({
    executionLogId: execLog.id,
    status: 'running',
    iterationNumber,
    n8nTriggered: triggered,
  });
}
