import { NextRequest } from 'next/server';
import { eq, desc } from 'drizzle-orm';
import { db } from '@/lib/db/connection';
import { submissions, ideaIterations } from '@/lib/db/schema';
import { apiError } from '@/lib/api/errors';
import { getCurrentState } from '@/lib/orchestrator/transitions';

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

  const currentState = await getCurrentState(id);

  const history = await db
    .select()
    .from(ideaIterations)
    .where(eq(ideaIterations.submissionId, id))
    .orderBy(desc(ideaIterations.enteredAt));

  return Response.json({
    submissionId: id,
    currentState: currentState?.state ?? submission.status,
    iterationNumber: currentState?.iterationNumber ?? 0,
    history,
  });
}
