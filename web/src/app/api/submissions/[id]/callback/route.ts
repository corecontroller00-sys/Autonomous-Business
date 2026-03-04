import { NextRequest } from 'next/server';
import { eq } from 'drizzle-orm';
import { db } from '@/lib/db/connection';
import {
  submissions,
  submissionSources,
  sourceDocuments,
  ideaModels,
  claimedProcessSteps,
  claimedMetrics,
  toolsMentioned,
  assumptions,
  categoryTags,
} from '@/lib/db/schema';
import { callbackPayloadSchema } from '@/lib/schemas/extraction';
import { apiError } from '@/lib/api/errors';
import { logAudit } from '@/lib/audit/log';
import { logApiCall } from '@/lib/audit/api-cost';
import { triggerAnalyzeWorkflow } from '@/lib/n8n/trigger-analyze';
import { businessModelTypes } from '@/lib/db/schema';

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;

  // 1. Validate callback payload
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return apiError('INVALID_BODY', 'Request body must be valid JSON', 400);
  }

  const parsed = callbackPayloadSchema.safeParse(body);
  if (!parsed.success) {
    return apiError('VALIDATION_ERROR', 'Invalid callback payload', 400, {
      issues: parsed.error.issues,
    });
  }

  const payload = parsed.data;

  // 2. Fetch submission
  const [submission] = await db
    .select()
    .from(submissions)
    .where(eq(submissions.id, id))
    .limit(1);

  if (!submission) return apiError('NOT_FOUND', 'Submission not found', 404);

  // 3. Handle extraction error
  if (payload.error) {
    await db
      .update(submissions)
      .set({
        status: 'failed',
        statusReason: payload.error_message ?? 'n8n extraction error',
        processingCompletedAt: new Date(),
      })
      .where(eq(submissions.id, id));

    await logAudit({
      eventType: 'status_change',
      entityType: 'submission',
      entityId: id,
      stage: 'ingest',
      actor: 'n8n',
      oldValue: { status: submission.status },
      newValue: { status: 'failed' },
      metadata: { errorMessage: payload.error_message },
    });

    return Response.json({ ok: true, status: 'failed' });
  }

  if (!payload.extraction_result) {
    return apiError('MISSING_RESULT', 'Callback must include extraction_result or error=true', 400);
  }

  const { idea_models } = payload.extraction_result;

  // 4. Handle empty / all-unprocessable case
  if (idea_models.length === 0) {
    await db
      .update(submissions)
      .set({
        status: 'unprocessable',
        statusReason: 'No business ideas detected (classification_confidence < 0.3 for all ideas)',
        processingCompletedAt: new Date(),
      })
      .where(eq(submissions.id, id));

    await logAudit({
      eventType: 'status_change',
      entityType: 'submission',
      entityId: id,
      stage: 'ingest',
      actor: 'n8n',
      oldValue: { status: submission.status },
      newValue: { status: 'unprocessable' },
    });

    return Response.json({ ok: true, status: 'unprocessable' });
  }

  // 5. Get source document for metadata (title, channel, published_date)
  const [sourceDoc] = payload.source_document_id
    ? await db
        .select()
        .from(sourceDocuments)
        .where(eq(sourceDocuments.id, payload.source_document_id))
        .limit(1)
    : [undefined];

  // 6. Determine gate behavior from submission source
  const [sourceConfig] = await db
    .select({ requiresReview: submissionSources.requiresReview })
    .from(submissionSources)
    .where(eq(submissionSources.id, submission.source))
    .limit(1);

  const requiresReview = sourceConfig?.requiresReview ?? false;
  const totalIdeas = idea_models.length;

  // 7. Persist all idea models in a transaction
  const persistedIdeaIds: string[] = [];

  await db.transaction(async (tx) => {
    for (let i = 0; i < idea_models.length; i++) {
      const raw = idea_models[i];
      const ideaNumber = i + 1;

      // Parse published date from source doc metadata if available
      const publishedDate =
        (sourceDoc?.metadata as Record<string, unknown> | null)?.upload_date != null
          ? String((sourceDoc!.metadata as Record<string, unknown>).upload_date).replace(
              /(\d{4})(\d{2})(\d{2})/,
              '$1-$2-$3',
            )
          : null;

      const [idea] = await tx
        .insert(ideaModels)
        .values({
          submissionId: id,
          ideaNumber,
          totalIdeasInSource: totalIdeas,
          sourceUrl: submission.url,
          sourceCreator: sourceDoc?.channelName ?? raw.business_model_type,
          sourcePublishedDate: publishedDate,
          videoId: payload.video_id ?? sourceDoc?.videoId,
          sourceType: 'youtube_video',
          businessModelType: raw.business_model_type,
          classificationConfidence: String(raw.classification_confidence),
          summary: raw.summary,
          timeSensitivity: raw.time_sensitivity,
          marketWindowDeadline: raw.market_window_deadline,
        })
        .returning();

      persistedIdeaIds.push(idea.id);

      // Process steps
      if (raw.claimed_process.length > 0) {
        await tx.insert(claimedProcessSteps).values(
          raw.claimed_process.map((step) => ({
            ideaModelId: idea.id,
            stepNumber: step.step_number,
            description: step.description,
            category: step.category,
            citationTimestampStart: step.citation_timestamp_start,
            citationTimestampEnd: step.citation_timestamp_end,
            citationQuote: step.citation_quote,
            confidence: String(step.confidence),
          })),
        );
      }

      // Metrics
      if (raw.claimed_metrics.length > 0) {
        await tx.insert(claimedMetrics).values(
          raw.claimed_metrics.map((m) => ({
            ideaModelId: idea.id,
            metricName: m.metric_name,
            value: m.value,
            citation: m.citation,
            verified: m.verified,
          })),
        );
      }

      // Tools
      if (raw.tools_mentioned.length > 0) {
        await tx.insert(toolsMentioned).values(
          raw.tools_mentioned.map((tool) => ({
            ideaModelId: idea.id,
            toolName: tool,
          })),
        );
      }

      // Assumptions
      if (raw.assumptions.length > 0) {
        await tx.insert(assumptions).values(
          raw.assumptions.map((a) => ({
            ideaModelId: idea.id,
            statement: a.statement,
            riskLevel: a.risk_level,
            yourContext: a.your_context,
          })),
        );
      }

      // Category tags
      if (raw.category_tags.length > 0) {
        await tx.insert(categoryTags).values(
          raw.category_tags.map((tag) => ({
            ideaModelId: idea.id,
            tag,
          })),
        );
      }
    }

    // Update submission status
    const finalStatus = requiresReview ? 'pending_review' : 'ingested';
    await tx
      .update(submissions)
      .set({
        status: finalStatus,
        processingCompletedAt: new Date(),
      })
      .where(eq(submissions.id, id));
  });

  // 8. Log status transition
  const finalStatus = requiresReview ? 'pending_review' : 'ingested';

  await logAudit({
    eventType: 'status_change',
    entityType: 'submission',
    entityId: id,
    stage: 'ingest',
    actor: 'n8n',
    oldValue: { status: submission.status },
    newValue: { status: finalStatus },
    metadata: { ideaCount: totalIdeas, requiresReview },
  });

  // 9. Log Claude extraction API call
  await logApiCall({
    submissionId: id,
    stage: 'ingest',
    serviceName: 'claude_cli',
    operation: 'extraction',
    requestDurationMs: payload.metadata?.extraction_duration_ms,
    success: true,
  });

  // 10. Auto-trigger ANALYZE for human sources (ingested = no review gate)
  if (finalStatus === 'ingested') {
    for (const ideaId of persistedIdeaIds) {
      try {
        // Look up the idea model's business_model_type -> framework_variant
        const [idea] = await db
          .select({ businessModelType: ideaModels.businessModelType })
          .from(ideaModels)
          .where(eq(ideaModels.id, ideaId))
          .limit(1);

        const [bmt] = idea
          ? await db
              .select({ frameworkVariant: businessModelTypes.frameworkVariant })
              .from(businessModelTypes)
              .where(eq(businessModelTypes.id, idea.businessModelType))
              .limit(1)
          : [undefined];

        const frameworkVariant = bmt?.frameworkVariant ?? 'default';

        await db
          .update(ideaModels)
          .set({ analyzeStatus: 'queued', pipelineStage: 'analyze' })
          .where(eq(ideaModels.id, ideaId));

        await triggerAnalyzeWorkflow({ ideaModelId: ideaId, frameworkVariant });
      } catch (err) {
        console.error(`Failed to auto-trigger analyze for idea_model ${ideaId}:`, err);
      }
    }
  }

  return Response.json({
    ok: true,
    status: finalStatus,
    ideaCount: totalIdeas,
    ideaModelIds: persistedIdeaIds,
  });
}
