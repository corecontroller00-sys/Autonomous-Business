import { NextRequest } from 'next/server';
import { eq } from 'drizzle-orm';
import { db } from '@/lib/db/connection';
import { submissions, sourceDocuments, processes } from '@/lib/db/schema';
import { apiError } from '@/lib/api/errors';
import { logAudit } from '@/lib/audit/log';
import { checkProcessingLimit, claimAndTrigger } from '@/lib/api/processing-limit';

export async function POST(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;

  const [submission] = await db
    .select()
    .from(submissions)
    .where(eq(submissions.id, id))
    .limit(1);

  if (!submission) return apiError('NOT_FOUND', 'Submission not found', 404);

  if (submission.status !== 'failed' && submission.status !== 'processing' && submission.status !== 'queued') {
    return apiError(
      'INVALID_STATUS',
      `Cannot reprocess a submission with status '${submission.status}'. Expected 'failed', 'processing', or 'queued'.`,
      409,
    );
  }

  const oldStatus = submission.status;

  // Clean stale data and reset status atomically
  const [updated] = await db.transaction(async (tx) => {
    // Delete processes first — cascade handles all 7 child tables
    await tx.delete(processes).where(eq(processes.submissionId, id));
    // Delete source documents
    await tx.delete(sourceDocuments).where(eq(sourceDocuments.submissionId, id));
    // Reset submission status
    return tx
      .update(submissions)
      .set({
        status: 'queued',
        processingStartedAt: null,
        processingWorkerId: null,
        processingCompletedAt: null,
        statusReason: null,
        // retryCount intentionally NOT reset — preserves history
      })
      .where(eq(submissions.id, id))
      .returning();
  });

  await logAudit({
    eventType: 'manual_reprocess',
    entityType: 'submission',
    entityId: id,
    stage: 'ingest',
    actor: 'user',
    oldValue: { status: oldStatus },
    newValue: { status: 'queued' },
  });

  // Check processing concurrency limit, then trigger n8n if a slot is available
  let responseStatus = updated.status;
  const limitCheck = await checkProcessingLimit('ingest');
  if (limitCheck.allowed) {
    const triggered = await claimAndTrigger(updated);
    if (triggered) responseStatus = 'processing';
  }

  return Response.json({ id: updated.id, status: responseStatus });
}
