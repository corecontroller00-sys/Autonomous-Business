import { NextRequest } from 'next/server';
import { eq } from 'drizzle-orm';
import { db } from '@/lib/db/connection';
import { approvalGates, submissions } from '@/lib/db/schema';
import { apiError } from '@/lib/api/errors';
import { logAudit } from '@/lib/audit/log';
import { evaluateTransition } from '@/lib/orchestrator/state-machine';
import { recordTransition, getIdeaContext, getCurrentState } from '@/lib/orchestrator/transitions';
import { triggerSynthesizeWorkflow } from '@/lib/n8n/trigger-synthesize';

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;

  let body: { action: 'approve' | 'reject' | 'modify'; response?: Record<string, unknown>; responded_by?: string };
  try {
    body = await req.json();
  } catch {
    return apiError('INVALID_BODY', 'Request body must be valid JSON', 400);
  }

  if (!['approve', 'reject', 'modify'].includes(body.action)) {
    return apiError('INVALID_ACTION', 'action must be approve, reject, or modify', 400);
  }

  // Fetch the gate
  const [gate] = await db
    .select()
    .from(approvalGates)
    .where(eq(approvalGates.id, id))
    .limit(1);

  if (!gate) return apiError('NOT_FOUND', 'Approval gate not found', 404);

  if (gate.status !== 'pending') {
    return apiError('ALREADY_RESPONDED', `Gate already ${gate.status}`, 400);
  }

  // Check expiration
  if (new Date() > gate.expiresAt) {
    await db
      .update(approvalGates)
      .set({ status: 'expired' })
      .where(eq(approvalGates.id, id));
    return apiError('EXPIRED', 'Approval gate has expired', 400);
  }

  // Map action to gate status
  const statusMap = { approve: 'approved', reject: 'rejected', modify: 'modified' } as const;
  const newStatus = statusMap[body.action];

  // Update the gate
  await db
    .update(approvalGates)
    .set({
      status: newStatus,
      respondedAt: new Date(),
      response: body.response ?? null,
      respondedBy: body.responded_by ?? 'user',
    })
    .where(eq(approvalGates.id, id));

  // Log audit
  await logAudit({
    eventType: 'gate_responded',
    entityType: 'approval_gate',
    entityId: id,
    stage: 'iterate',
    actor: body.responded_by ?? 'user',
    oldValue: { status: 'pending' },
    newValue: { status: newStatus, response: body.response },
  });

  // Handle post-response actions based on gate type and response
  if (body.action === 'approve') {
    const ctx = await getIdeaContext(gate.submissionId);
    const currentStateInfo = await getCurrentState(gate.submissionId);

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
          { gateId: id, diagnosisReportId: payload?.diagnosisReportId },
        );

        // Update submission status
        await db
          .update(submissions)
          .set({ status: 'synthesized' })
          .where(eq(submissions.id, gate.submissionId));

        // Trigger synthesize for next iteration
        triggerSynthesizeWorkflow({ submissionId: gate.submissionId }).catch((err) =>
          console.error(`Failed to trigger synthesize after gate approval:`, err),
        );
      }

      return Response.json({ ok: true, status: newStatus, nextAction: 'synthesize_triggered' });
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
          { gateId: id },
        );

        await db
          .update(submissions)
          .set({ status: 'succeeded' })
          .where(eq(submissions.id, gate.submissionId));

        return Response.json({ ok: true, status: newStatus, nextAction: 'succeeded' });
      }

      // Abandon confirmed
      await recordTransition(
        gate.submissionId,
        ctx.iterationNumber,
        'ABANDONED',
        'abandon_confirmed',
        { gateId: id },
      );

      await db
        .update(submissions)
        .set({ status: 'abandoned' })
        .where(eq(submissions.id, gate.submissionId));

      return Response.json({ ok: true, status: newStatus, nextAction: 'abandoned' });
    }
  }

  if (body.action === 'reject') {
    // Rejection of abandon → continue (create iteration_continuation gate)
    if (gate.gateType === 'abandon_confirmation') {
      // User rejected abandonment — they want to continue
      return Response.json({ ok: true, status: newStatus, nextAction: 'abandonment_rejected_awaiting_direction' });
    }

    // Rejection of iteration → abandon
    if (gate.gateType === 'iteration_continuation') {
      return Response.json({ ok: true, status: newStatus, nextAction: 'iteration_rejected' });
    }
  }

  return Response.json({ ok: true, status: newStatus });
}
