// Orchestrator Transitions — DB-integrated functions

import { db } from '@/lib/db/connection';
import {
  ideaIterations,
  submissions,
  executionPlaybooks,
  executionLogs,
  approvalGates,
} from '@/lib/db/schema';
import { eq, and, desc, sql, isNull } from 'drizzle-orm';
import { logAudit } from '@/lib/audit/log';
import type { IdeaContext, PipelineState, TransitionTrigger } from './state-machine';

/**
 * Record a state transition: close the current iteration row and open a new one.
 */
export async function recordTransition(
  submissionId: string,
  iterationNumber: number,
  state: PipelineState,
  trigger: TransitionTrigger,
  metadata?: Record<string, unknown>,
): Promise<string> {
  // Close the most recent open iteration (exitedAt IS NULL)
  const openRows = await db
    .select({ id: ideaIterations.id })
    .from(ideaIterations)
    .where(
      and(
        eq(ideaIterations.submissionId, submissionId),
        isNull(ideaIterations.exitedAt),
      ),
    )
    .orderBy(desc(ideaIterations.enteredAt))
    .limit(1);

  if (openRows.length > 0) {
    await db
      .update(ideaIterations)
      .set({ exitedAt: new Date() })
      .where(eq(ideaIterations.id, openRows[0].id));
  }

  // Insert new iteration row
  const [newRow] = await db
    .insert(ideaIterations)
    .values({
      submissionId,
      iterationNumber,
      state,
      trigger,
      metadata: metadata ?? null,
    })
    .returning({ id: ideaIterations.id });

  await logAudit({
    eventType: 'state_transition',
    entityType: 'submission',
    entityId: submissionId,
    stage: pipelineStateToStage(state),
    actor: 'orchestrator',
    oldValue: openRows.length > 0 ? { closedIterationId: openRows[0].id } : undefined,
    newValue: { state, iterationNumber, trigger },
    metadata,
  });

  return newRow.id;
}

/**
 * Build the IdeaContext for a submission by querying iterations, playbooks, and execution logs.
 */
export async function getIdeaContext(submissionId: string): Promise<IdeaContext> {
  // Latest iteration number
  const latestIteration = await db
    .select({ iterationNumber: ideaIterations.iterationNumber })
    .from(ideaIterations)
    .where(eq(ideaIterations.submissionId, submissionId))
    .orderBy(desc(ideaIterations.iterationNumber))
    .limit(1);

  const iterationNumber = latestIteration.length > 0 ? latestIteration[0].iterationNumber : 0;

  // Latest approved playbook for budget/abandon criteria
  const latestPlaybook = await db
    .select({
      budgetCapUsd: executionPlaybooks.budgetCapUsd,
      timeBudgetDays: executionPlaybooks.timeBudgetDays,
      abandonCriteria: executionPlaybooks.abandonCriteria,
      approvedAt: executionPlaybooks.approvedAt,
    })
    .from(executionPlaybooks)
    .where(eq(executionPlaybooks.submissionId, submissionId))
    .orderBy(desc(executionPlaybooks.createdAt))
    .limit(1);

  let budgetCapUsd = 500; // default
  let maxIterations = 5; // default
  let timeBudgetDeadline: Date | null = null;

  if (latestPlaybook.length > 0) {
    const pb = latestPlaybook[0];

    if (pb.budgetCapUsd) {
      budgetCapUsd = Number(pb.budgetCapUsd);
    }

    if (pb.abandonCriteria && typeof pb.abandonCriteria === 'object') {
      const criteria = pb.abandonCriteria as Record<string, unknown>;
      if (typeof criteria.maxIterations === 'number') {
        maxIterations = criteria.maxIterations;
      }
    }

    if (pb.timeBudgetDays && pb.approvedAt) {
      timeBudgetDeadline = new Date(
        new Date(pb.approvedAt).getTime() + Number(pb.timeBudgetDays) * 86_400_000,
      );
    }
  }

  // Cumulative spend from execution logs for all playbooks under this submission
  const spendResult = await db
    .select({
      totalSpend: sql<string>`COALESCE(SUM(${executionLogs.cumulativeSpendUsd}), '0')`,
    })
    .from(executionLogs)
    .innerJoin(executionPlaybooks, eq(executionLogs.playbookId, executionPlaybooks.id))
    .where(eq(executionPlaybooks.submissionId, submissionId));

  const cumulativeSpendUsd = spendResult.length > 0 ? Number(spendResult[0].totalSpend) : 0;

  return {
    iterationNumber,
    cumulativeSpendUsd,
    maxIterations,
    budgetCapUsd,
    timeBudgetDeadline,
  };
}

/**
 * Get the current state of a submission from the most recent open iteration.
 */
export async function getCurrentState(
  submissionId: string,
): Promise<{ state: PipelineState; iterationNumber: number } | null> {
  const rows = await db
    .select({
      state: ideaIterations.state,
      iterationNumber: ideaIterations.iterationNumber,
    })
    .from(ideaIterations)
    .where(
      and(
        eq(ideaIterations.submissionId, submissionId),
        isNull(ideaIterations.exitedAt),
      ),
    )
    .orderBy(desc(ideaIterations.enteredAt))
    .limit(1);

  if (rows.length === 0) return null;

  return {
    state: rows[0].state as PipelineState,
    iterationNumber: rows[0].iterationNumber,
  };
}

/**
 * Create an approval gate with a 72-hour expiration window.
 */
export async function createApprovalGate(
  submissionId: string,
  gateType: 'playbook_approval' | 'budget_authorization' | 'iteration_continuation' | 'abandon_confirmation' | 'threshold_extension' | 'revision_approval',
  payload: Record<string, unknown>,
): Promise<string> {
  const expiresAt = new Date(Date.now() + 72 * 60 * 60 * 1000); // 72 hours

  const [row] = await db
    .insert(approvalGates)
    .values({
      submissionId,
      gateType,
      payload,
      expiresAt,
    })
    .returning({ id: approvalGates.id });

  await logAudit({
    eventType: 'gate_created',
    entityType: 'approval_gate',
    entityId: row.id,
    actor: 'orchestrator',
    newValue: { submissionId, gateType, expiresAt: expiresAt.toISOString() },
    metadata: payload,
  });

  return row.id;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Map a PipelineState to the audit-log stage enum.
 */
function pipelineStateToStage(
  state: PipelineState,
): 'ingest' | 'analyze' | 'research' | 'synthesize' | 'plan_revision' | 'execute' | 'monitor' | 'diagnose' | 'iterate' | undefined {
  const map: Record<string, 'ingest' | 'analyze' | 'research' | 'synthesize' | 'plan_revision' | 'execute' | 'monitor' | 'diagnose' | 'iterate'> = {
    INGESTED: 'ingest',
    ANALYZED: 'analyze',
    RESEARCHED: 'research',
    SYNTHESIZED: 'synthesize',
    PLANNING: 'plan_revision',
    EXECUTING: 'execute',
    MONITORING: 'monitor',
    DIAGNOSED: 'diagnose',
    SUCCEEDED: 'iterate',
    ABANDONED: 'iterate',
    ERRORED: 'iterate',
  };
  return map[state];
}
