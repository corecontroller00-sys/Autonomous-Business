import { NextRequest } from 'next/server';
import { eq, asc } from 'drizzle-orm';
import { db } from '@/lib/db/connection';
import {
  executionLogs,
  executionActions,
  executionPlaybooks,
  playbookSteps,
} from '@/lib/db/schema';
import { apiError } from '@/lib/api/errors';

// ---------------------------------------------------------------------------
// GET /api/executions/[id] — get execution log with actions and playbook context
// ---------------------------------------------------------------------------
export async function GET(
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

  // 2. Fetch actions and playbook data in parallel
  const [actions, playbookRows, steps] = await Promise.all([
    db
      .select()
      .from(executionActions)
      .where(eq(executionActions.executionLogId, id))
      .orderBy(asc(executionActions.timestamp)),
    db
      .select()
      .from(executionPlaybooks)
      .where(eq(executionPlaybooks.id, execLog.playbookId))
      .limit(1),
    db
      .select()
      .from(playbookSteps)
      .where(eq(playbookSteps.playbookId, execLog.playbookId))
      .orderBy(asc(playbookSteps.stepNumber)),
  ]);

  const playbook = playbookRows[0] ?? null;

  return Response.json({
    ...execLog,
    actions,
    playbook: playbook
      ? {
          id: playbook.id,
          version: playbook.version,
          status: playbook.status,
          budgetCapUsd: playbook.budgetCapUsd,
          steps,
        }
      : null,
  });
}
