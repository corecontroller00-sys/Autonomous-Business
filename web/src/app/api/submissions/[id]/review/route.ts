import { NextRequest } from 'next/server';
import { eq } from 'drizzle-orm';
import { db } from '@/lib/db/connection';
import { submissions, ideaModels, businessModelTypes } from '@/lib/db/schema';
import { reviewActionSchema } from '@/lib/schemas/submission';
import { apiError } from '@/lib/api/errors';
import { logAudit } from '@/lib/audit/log';
import { triggerAnalyzeWorkflow } from '@/lib/n8n/trigger-analyze';

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;

  const [submission] = await db
    .select()
    .from(submissions)
    .where(eq(submissions.id, id))
    .limit(1);

  if (!submission) return apiError('NOT_FOUND', 'Submission not found', 404);

  if (submission.status !== 'pending_review') {
    return apiError(
      'INVALID_STATUS',
      `Cannot review a submission with status '${submission.status}'. Expected 'pending_review'.`,
      409,
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return apiError('INVALID_BODY', 'Request body must be valid JSON', 400);
  }

  const parsed = reviewActionSchema.safeParse(body);
  if (!parsed.success) {
    return apiError('VALIDATION_ERROR', 'Invalid request body', 400, {
      issues: parsed.error.issues,
    });
  }

  const { action, reason } = parsed.data;
  const newStatus = action === 'approve' ? 'approved' : 'rejected';
  const reviewedBy = req.headers.get('x-user-id') ?? 'unknown';

  const [updated] = await db
    .update(submissions)
    .set({
      status: newStatus,
      statusReason: reason,
      reviewedAt: new Date(),
      reviewedBy,
    })
    .where(eq(submissions.id, id))
    .returning();

  await logAudit({
    eventType: 'review_decision',
    entityType: 'submission',
    entityId: id,
    stage: 'ingest',
    actor: reviewedBy,
    oldValue: { status: submission.status },
    newValue: { status: newStatus },
    metadata: { action, reason },
  });

  // Auto-trigger ANALYZE for all idea models on approval
  if (action === 'approve') {
    const ideas = await db
      .select({ id: ideaModels.id, businessModelType: ideaModels.businessModelType })
      .from(ideaModels)
      .where(eq(ideaModels.submissionId, id));

    for (const idea of ideas) {
      try {
        const [bmt] = await db
          .select({ frameworkVariant: businessModelTypes.frameworkVariant })
          .from(businessModelTypes)
          .where(eq(businessModelTypes.id, idea.businessModelType))
          .limit(1);

        const frameworkVariant = bmt?.frameworkVariant ?? 'default';

        await db
          .update(ideaModels)
          .set({ analyzeStatus: 'queued', pipelineStage: 'analyze' })
          .where(eq(ideaModels.id, idea.id));

        await triggerAnalyzeWorkflow({ ideaModelId: idea.id, frameworkVariant });
      } catch (err) {
        console.error(`Failed to auto-trigger analyze for idea_model ${idea.id}:`, err);
      }
    }
  }

  return Response.json({ id: updated.id, status: updated.status });
}
