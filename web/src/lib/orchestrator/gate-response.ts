import { eq } from 'drizzle-orm';
import { db } from '@/lib/db/connection';
import {
  approvalGates,
  submissions,
  executionPlaybooks,
  executionLogs,
  revisions,
  projects,
  monitoringSchedules,
} from '@/lib/db/schema';
import { getSetting } from '@/lib/scheduler/settings';
import { logAudit } from '@/lib/audit/log';
import { evaluateTransition } from '@/lib/orchestrator/state-machine';
import {
  recordTransition,
  getIdeaContext,
  getCurrentState,
} from '@/lib/orchestrator/transitions';
import { triggerSynthesizeWorkflow } from '@/lib/n8n/trigger-synthesize';
import { triggerExecuteWorkflow } from '@/lib/n8n/trigger-execute';
import { getOrCreateProject, createRevision } from '@/lib/services/project';
import { triggerPlanRevisionWorkflow } from '@/lib/n8n/trigger-plan-revision';

export type GateAction = 'approve' | 'reject' | 'modify';

export type GateResponseResult =
  | { ok: true; status: string; nextAction?: string }
  | {
      ok: false;
      code: 'INVALID_ACTION' | 'NOT_FOUND' | 'ALREADY_RESPONDED' | 'EXPIRED';
      message: string;
    };

/**
 * Respond to an approval gate and run all post-response side effects
 * (playbook approval → project/revision + plan-revision trigger; revision
 * approval → execution log + execute trigger; iteration continuation →
 * state transition + synthesize trigger; abandon/success → finalize).
 *
 * This is the single code path for gate responses: the API route wraps it
 * for humans, and the autopilot (M7) calls it with respondedBy='autopilot'
 * so every guard and side effect behaves identically.
 */
export async function respondToGate(params: {
  gateId: string;
  action: GateAction;
  respondedBy?: string;
  response?: Record<string, unknown>;
}): Promise<GateResponseResult> {
  const { gateId, action } = params;
  const respondedBy = params.respondedBy ?? 'user';

  if (!['approve', 'reject', 'modify'].includes(action)) {
    return {
      ok: false,
      code: 'INVALID_ACTION',
      message: 'action must be approve, reject, or modify',
    };
  }

  // Fetch the gate
  const [gate] = await db
    .select()
    .from(approvalGates)
    .where(eq(approvalGates.id, gateId))
    .limit(1);

  if (!gate) {
    return { ok: false, code: 'NOT_FOUND', message: 'Approval gate not found' };
  }

  if (gate.status !== 'pending') {
    return {
      ok: false,
      code: 'ALREADY_RESPONDED',
      message: `Gate already ${gate.status}`,
    };
  }

  // Check expiration
  if (new Date() > gate.expiresAt) {
    await db
      .update(approvalGates)
      .set({ status: 'expired' })
      .where(eq(approvalGates.id, gateId));
    return { ok: false, code: 'EXPIRED', message: 'Approval gate has expired' };
  }

  // Map action to gate status
  const statusMap = { approve: 'approved', reject: 'rejected', modify: 'modified' } as const;
  const newStatus = statusMap[action];

  // Update the gate
  await db
    .update(approvalGates)
    .set({
      status: newStatus,
      respondedAt: new Date(),
      response: params.response ?? null,
      respondedBy,
    })
    .where(eq(approvalGates.id, gateId));

  // Log audit
  await logAudit({
    eventType: 'gate_responded',
    entityType: 'approval_gate',
    entityId: gateId,
    stage: 'iterate',
    actor: respondedBy,
    oldValue: { status: 'pending' },
    newValue: { status: newStatus, response: params.response },
  });

  // Handle post-response actions based on gate type and response
  if (action === 'approve') {
    const ctx = await getIdeaContext(gate.submissionId);
    const currentStateInfo = await getCurrentState(gate.submissionId);

    if (gate.gateType === 'playbook_approval') {
      // Playbook approved — create project, revision, trigger PLAN REVISION
      const payload = gate.payload as Record<string, unknown>;
      const playbookIds = (payload?.playbookIds as string[]) ?? [];

      if (playbookIds.length > 0) {
        // Update playbook(s) to approved
        for (const pbId of playbookIds) {
          await db
            .update(executionPlaybooks)
            .set({ status: 'approved', approvedAt: new Date(), approvedBy: respondedBy })
            .where(eq(executionPlaybooks.id, pbId));
        }

        const primaryPlaybookId = playbookIds[0];

        // Get playbook details for project name
        const [playbook] = await db
          .select()
          .from(executionPlaybooks)
          .where(eq(executionPlaybooks.id, primaryPlaybookId))
          .limit(1);

        // Create or get project
        const { id: projectId } = await getOrCreateProject({
          submissionId: gate.submissionId,
          playbookId: primaryPlaybookId,
          name: (playbook?.mvt as Record<string, unknown>)?.core_assumption as string
            ?? `Project for ${gate.submissionId.slice(0, 8)}`,
        });

        // Create revision
        const { id: revisionId } = await createRevision({
          projectId,
          playbookId: primaryPlaybookId,
        });

        // Update submission status to 'planning'
        await db
          .update(submissions)
          .set({ status: 'planning' })
          .where(eq(submissions.id, gate.submissionId));

        await recordTransition(
          gate.submissionId,
          ctx.iterationNumber || 1,
          'PLANNING',
          'playbook_approved',
          { gateId, playbookId: primaryPlaybookId, projectId, revisionId },
        );

        // Trigger PLAN REVISION workflow
        triggerPlanRevisionWorkflow({
          submissionId: gate.submissionId,
          playbookId: primaryPlaybookId,
          projectId,
          revisionId,
        }).catch((err) =>
          console.error('Failed to trigger plan-revision after approval:', err),
        );
      }

      return { ok: true, status: newStatus, nextAction: 'plan_revision_triggered' };
    }

    if (gate.gateType === 'revision_approval') {
      // Revision approved — create execution log, trigger EXECUTE
      const payload = gate.payload as Record<string, unknown>;
      const revisionId = payload?.revisionId as string;
      const playbookId = payload?.playbookId as string;
      const projectId = payload?.projectId as string;

      if (revisionId && playbookId) {
        // Update revision status
        await db
          .update(revisions)
          .set({ status: 'approved' })
          .where(eq(revisions.id, revisionId));

        // Create execution log
        const [execLog] = await db
          .insert(executionLogs)
          .values({
            playbookId,
            revisionId,
            iterationNumber: ctx.iterationNumber || 1,
            status: 'running',
            startedAt: new Date(),
            totalSpendUsd: '0',
            cumulativeSpendUsd: '0',
          })
          .returning();

        // Create the monitoring schedule for this execution (M7 cadence).
        // onConflictDoNothing: execution_log_id is unique — re-approvals of
        // the same execution never duplicate the schedule.
        const intervalHours = Number(
          await getSetting<number>('monitor_interval_hours_default', 24),
        );
        await db
          .insert(monitoringSchedules)
          .values({
            submissionId: gate.submissionId,
            executionLogId: execLog.id,
            intervalHours,
            nextRunAt: new Date(Date.now() + intervalHours * 3600_000),
            diagnosePolicy: 'on_decline_or_final',
          })
          .onConflictDoNothing({ target: monitoringSchedules.executionLogId });

        // Update project's current revision
        if (projectId) {
          await db
            .update(projects)
            .set({ currentRevisionId: revisionId, updatedAt: new Date() })
            .where(eq(projects.id, projectId));
        }

        // Update submission status
        await db
          .update(submissions)
          .set({ status: 'executing' })
          .where(eq(submissions.id, gate.submissionId));

        await recordTransition(
          gate.submissionId,
          ctx.iterationNumber || 1,
          'EXECUTING',
          'revision_approved',
          { gateId, revisionId, executionLogId: execLog.id },
        );

        // Trigger EXECUTE workflow
        triggerExecuteWorkflow({
          executionLogId: execLog.id,
          playbookId,
          submissionId: gate.submissionId,
        }).catch((err) =>
          console.error('Failed to trigger execute after revision approval:', err),
        );
      }

      return { ok: true, status: newStatus, nextAction: 'execute_triggered' };
    }

    if (gate.gateType === 'iteration_continuation') {
      // Approved to continue — record transition and trigger synthesize
      const payload = gate.payload as Record<string, unknown>;
      const recommendation = (payload?.recommendation as string) ?? 'tweak';
      const trigger = recommendation === 'pivot' ? 'pivot_approved' : 'tweak_approved';
      const result = evaluateTransition(
        currentStateInfo?.state ?? 'DIAGNOSED',
        trigger,
        ctx,
      );

      if (result.nextState !== currentStateInfo?.state) {
        await recordTransition(
          gate.submissionId,
          ctx.iterationNumber + 1,
          result.nextState,
          trigger,
          { gateId, diagnosisReportId: payload?.diagnosisReportId },
        );

        // Trigger synthesize for next iteration
        // NOTE: Do NOT set status to 'synthesized' here — the synthesize callback
        // will set it when complete. Setting it prematurely breaks the callback's
        // duplicate guard and prevents the approval gate from being created.
        triggerSynthesizeWorkflow({ submissionId: gate.submissionId }).catch((err) =>
          console.error(`Failed to trigger synthesize after gate approval:`, err),
        );
      }

      return { ok: true, status: newStatus, nextAction: 'synthesize_triggered' };
    }

    if (gate.gateType === 'abandon_confirmation') {
      const payload = gate.payload as Record<string, unknown>;

      // Check if this is actually a success confirmation
      if (payload?.what === 'Confirm this business idea test succeeded') {
        await recordTransition(
          gate.submissionId,
          ctx.iterationNumber,
          'SUCCEEDED',
          'success_confirmed',
          { gateId },
        );

        await db
          .update(submissions)
          .set({ status: 'succeeded' })
          .where(eq(submissions.id, gate.submissionId));

        return { ok: true, status: newStatus, nextAction: 'succeeded' };
      }

      // Abandon confirmed
      await recordTransition(
        gate.submissionId,
        ctx.iterationNumber,
        'ABANDONED',
        'abandon_confirmed',
        { gateId },
      );

      await db
        .update(submissions)
        .set({ status: 'abandoned' })
        .where(eq(submissions.id, gate.submissionId));

      return { ok: true, status: newStatus, nextAction: 'abandoned' };
    }
  }

  if (action === 'reject') {
    // Rejection of abandon → continue (create iteration_continuation gate)
    if (gate.gateType === 'abandon_confirmation') {
      // User rejected abandonment — they want to continue
      return {
        ok: true,
        status: newStatus,
        nextAction: 'abandonment_rejected_awaiting_direction',
      };
    }

    // Rejection of iteration → abandon
    if (gate.gateType === 'iteration_continuation') {
      return { ok: true, status: newStatus, nextAction: 'iteration_rejected' };
    }
  }

  return { ok: true, status: newStatus };
}
