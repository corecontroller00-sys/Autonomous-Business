import { NextRequest } from 'next/server';
import { eq } from 'drizzle-orm';
import { db } from '@/lib/db/connection';
import { submissions } from '@/lib/db/schema';
import { apiError } from '@/lib/api/errors';
import { verifySubmissionCitations } from '@/lib/verification/citation-verify';

/**
 * Re-run citation verification (phase 1.5) for a submission's process steps.
 * Idempotent — results are overwritten each run.
 */
export async function POST(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;

  const [submission] = await db
    .select({ id: submissions.id })
    .from(submissions)
    .where(eq(submissions.id, id))
    .limit(1);
  if (!submission) return apiError('NOT_FOUND', 'Submission not found', 404);

  try {
    const summary = await verifySubmissionCitations(id);
    return Response.json({ ok: true, ...summary });
  } catch (err) {
    return apiError(
      'VERIFICATION_FAILED',
      err instanceof Error ? err.message : 'Citation verification failed',
      422,
    );
  }
}
