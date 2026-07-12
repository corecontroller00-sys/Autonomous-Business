import { NextRequest } from 'next/server';
import { eq } from 'drizzle-orm';
import { db } from '@/lib/db/connection';
import { executionPlaybooks } from '@/lib/db/schema';
import { apiError } from '@/lib/api/errors';
import { logAudit } from '@/lib/audit/log';
import { recordTransition } from '@/lib/orchestrator/transitions';

// ---------------------------------------------------------------------------
// POST /api/playbooks/[id]/approve — approve a playbook for execution
// ---------------------------------------------------------------------------
export async function POST(
  req: NextRequest,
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

  // 2. Verify status is pending_approval
  if (playbook.status !== 'pending_approval') {
    return apiError(
      'INVALID_STATUS',
      `Playbook status must be 'pending_approval' to approve, got '${playbook.status}'`,
      400,
    );
  }

  // 3. Parse optional body for approvedBy
  let approvedBy = 'user';
  try {
    const body = await req.json();
    if (body?.approved_by && typeof body.approved_by === 'string') {
      approvedBy = body.approved_by;
    }
  } catch {
    // No body or invalid JSON — use default approvedBy
  }

  // 4. Update status to approved
  await db
    .update(executionPlaybooks)
    .set({
      status: 'approved',
      approvedAt: new Date(),
      approvedBy,
    })
    .where(eq(executionPlaybooks.id, id));

  // 5. Log audit
  await logAudit({
    eventType: 'playbook_approved',
    entityType: 'playbook',
    entityId: id,
    stage: 'synthesize',
    actor: approvedBy,
    oldValue: { status: 'pending_approval' },
    newValue: { status: 'approved' },
    metadata: {
      submissionId: playbook.submissionId,
      experimentId: playbook.experimentId,
      version: playbook.version,
    },
  });

  // 6. Record state transition (trigger: playbook_approved)
  if (playbook.submissionId) {
    await recordTransition(
      playbook.submissionId,
      1,
      'SYNTHESIZED',
      'playbook_approved',
      { playbookId: id, approvedBy },
    );
  }

  return Response.json({ id, status: 'approved' });
}
