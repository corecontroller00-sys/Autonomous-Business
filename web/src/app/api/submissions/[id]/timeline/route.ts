import { NextRequest } from 'next/server';
import { eq, desc } from 'drizzle-orm';
import { db } from '@/lib/db/connection';
import { submissions, ideaIterations, approvalGates } from '@/lib/db/schema';
import { apiError } from '@/lib/api/errors';

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;

  const [submission] = await db
    .select()
    .from(submissions)
    .where(eq(submissions.id, id))
    .limit(1);

  if (!submission) return apiError('NOT_FOUND', 'Submission not found', 404);

  // Get state transitions
  const transitions = await db
    .select()
    .from(ideaIterations)
    .where(eq(ideaIterations.submissionId, id))
    .orderBy(desc(ideaIterations.enteredAt));

  // Get approval gates
  const gates = await db
    .select()
    .from(approvalGates)
    .where(eq(approvalGates.submissionId, id))
    .orderBy(desc(approvalGates.createdAt));

  // Build unified timeline
  const events = [
    ...transitions.map((t) => ({
      type: 'state_transition' as const,
      timestamp: t.enteredAt,
      state: t.state,
      trigger: t.trigger,
      iterationNumber: t.iterationNumber,
      metadata: t.metadata,
    })),
    ...gates.map((g) => ({
      type: 'approval_gate' as const,
      timestamp: g.createdAt,
      gateType: g.gateType,
      status: g.status,
      expiresAt: g.expiresAt,
      respondedAt: g.respondedAt,
      respondedBy: g.respondedBy,
    })),
  ].sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());

  return Response.json({ submissionId: id, events });
}
