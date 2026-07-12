import { NextRequest } from 'next/server';
import { eq } from 'drizzle-orm';
import { db } from '@/lib/db/connection';
import { executionPlaybooks } from '@/lib/db/schema';
import { apiError } from '@/lib/api/errors';
import { logAudit } from '@/lib/audit/log';

// ---------------------------------------------------------------------------
// POST /api/playbooks/[id]/reject — reject a playbook
// ---------------------------------------------------------------------------
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;

  // 1. Parse optional body for reason
  let reason: string | undefined;
  try {
    const body = await req.json();
    if (body?.reason && typeof body.reason === 'string') {
      reason = body.reason;
    }
  } catch {
    // No body or invalid JSON — reason stays undefined
  }

  // 2. Fetch playbook
  const [playbook] = await db
    .select()
    .from(executionPlaybooks)
    .where(eq(executionPlaybooks.id, id))
    .limit(1);

  if (!playbook) return apiError('NOT_FOUND', 'Playbook not found', 404);

  // 3. Verify status is pending_approval
  if (playbook.status !== 'pending_approval') {
    return apiError(
      'INVALID_STATUS',
      `Playbook status must be 'pending_approval' to reject, got '${playbook.status}'`,
      400,
    );
  }

  // 4. Update status to rejected
  await db
    .update(executionPlaybooks)
    .set({ status: 'rejected' })
    .where(eq(executionPlaybooks.id, id));

  // 5. Log audit with reason
  await logAudit({
    eventType: 'playbook_rejected',
    entityType: 'playbook',
    entityId: id,
    stage: 'synthesize',
    actor: 'user',
    oldValue: { status: 'pending_approval' },
    newValue: { status: 'rejected' },
    metadata: {
      submissionId: playbook.submissionId,
      experimentId: playbook.experimentId,
      version: playbook.version,
      reason,
    },
  });

  return Response.json({ id, status: 'rejected' });
}
