import { NextRequest } from 'next/server';
import { eq } from 'drizzle-orm';
import { db } from '@/lib/db/connection';
import {
  submissions,
  submissionSources,
  sourceDocuments,
  processes,
  processSteps,
  techniques,
  decisionFrameworks,
  commonMistakes,
  processTools,
  processMetrics,
  processAssumptions,
} from '@/lib/db/schema';
import { callbackPayloadSchema } from '@/lib/schemas/extraction';
import { apiError } from '@/lib/api/errors';
import { requireCallbackSecret } from '@/lib/api/callback-auth';
import { logAudit } from '@/lib/audit/log';
import { logApiCall } from '@/lib/audit/api-cost';
import { drainIngestQueue } from '@/lib/api/processing-limit';

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const authFailure = requireCallbackSecret(req);
  if (authFailure) return authFailure;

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

    // A processing slot just freed up — trigger next queued item(s)
    drainIngestQueue().catch((err) =>
      console.error('drainIngestQueue failed after error callback:', err),
    );

    return Response.json({ ok: true, status: 'failed' });
  }

  if (!payload.extraction_result) {
    return apiError('MISSING_RESULT', 'Callback must include extraction_result or error=true', 400);
  }

  const { source_metadata, processes: extractedProcesses } = payload.extraction_result;

  // 4. Handle empty processes → unprocessable
  if (extractedProcesses.length === 0) {
    await db
      .update(submissions)
      .set({
        status: 'unprocessable',
        statusReason: 'No executable processes detected in source',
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

    drainIngestQueue().catch((err) =>
      console.error('drainIngestQueue failed after unprocessable callback:', err),
    );

    return Response.json({ ok: true, status: 'unprocessable' });
  }

  // 5. Get source document for metadata
  const [sourceDoc] = payload.source_document_id
    ? await db
        .select()
        .from(sourceDocuments)
        .where(eq(sourceDocuments.id, payload.source_document_id))
        .limit(1)
    : [undefined];

  // 6. Update source_documents with source-level metadata
  if (payload.source_document_id) {
    await db
      .update(sourceDocuments)
      .set({
        businessModelType: source_metadata.business_model_type,
        classificationConfidence: String(source_metadata.classification_confidence),
        summary: source_metadata.summary,
        categoryTags: source_metadata.category_tags,
        timeSensitivity: source_metadata.time_sensitivity,
        marketWindowDeadline: source_metadata.market_window_deadline ?? null,
      })
      .where(eq(sourceDocuments.id, payload.source_document_id));
  }

  // 7. Determine gate behavior from submission source
  const [sourceConfig] = await db
    .select({ requiresReview: submissionSources.requiresReview })
    .from(submissionSources)
    .where(eq(submissionSources.id, submission.source))
    .limit(1);

  const requiresReview = sourceConfig?.requiresReview ?? false;
  const totalProcesses = extractedProcesses.length;

  // Parse published date from source doc metadata if available
  const publishedDate =
    (sourceDoc?.metadata as Record<string, unknown> | null)?.upload_date != null
      ? String((sourceDoc!.metadata as Record<string, unknown>).upload_date).replace(
          /(\d{4})(\d{2})(\d{2})/,
          '$1-$2-$3',
        )
      : null;

  // 8. Persist all processes in a transaction
  const persistedProcessIds: string[] = [];

  await db.transaction(async (tx) => {
    for (let i = 0; i < extractedProcesses.length; i++) {
      const raw = extractedProcesses[i];
      const processNumber = i + 1;

      const [proc] = await tx
        .insert(processes)
        .values({
          submissionId: id,
          processNumber,
          totalProcessesInSource: totalProcesses,
          name: raw.name,
          category: raw.category,
          goal: raw.goal,
          depthScore: String(raw.depth_score),
          prerequisites: raw.prerequisites,
          expectedOutcome: raw.expected_outcome ?? null,
          sourceUrl: submission.url,
          sourceCreator: sourceDoc?.channelName ?? source_metadata.business_model_type,
          sourcePublishedDate: publishedDate,
          videoId: payload.video_id ?? sourceDoc?.videoId,
          sourceType: 'youtube_video',
          citationTimestampStart: raw.citation_timestamp_start ?? null,
          citationTimestampEnd: raw.citation_timestamp_end ?? null,
        })
        .returning();

      persistedProcessIds.push(proc.id);

      // Steps
      if (raw.steps.length > 0) {
        await tx.insert(processSteps).values(
          raw.steps.map((step) => ({
            processId: proc.id,
            stepNumber: step.step_number,
            title: step.title,
            instruction: step.instruction,
            tips: step.tips,
            gotchas: step.gotchas,
            expectedDuration: step.expected_duration ?? null,
            citationTimestampStart: step.citation_timestamp_start ?? null,
            citationTimestampEnd: step.citation_timestamp_end ?? null,
            citationQuote: step.citation_quote ?? null,
            confidence: step.confidence != null ? String(step.confidence) : null,
          })),
        );
      }

      // Techniques
      if (raw.techniques.length > 0) {
        await tx.insert(techniques).values(
          raw.techniques.map((t) => ({
            processId: proc.id,
            name: t.name,
            description: t.description,
            implementation: t.implementation ?? null,
            whenToUse: t.when_to_use ?? null,
            whenNotToUse: t.when_not_to_use ?? null,
            citationTimestampStart: t.citation_timestamp_start ?? null,
            citationTimestampEnd: t.citation_timestamp_end ?? null,
            citationQuote: t.citation_quote ?? null,
          })),
        );
      }

      // Decision frameworks
      if (raw.decision_frameworks.length > 0) {
        await tx.insert(decisionFrameworks).values(
          raw.decision_frameworks.map((df) => ({
            processId: proc.id,
            name: df.name,
            description: df.description,
            options: df.options,
            recommendation: df.recommendation ?? null,
            citationQuote: df.citation_quote ?? null,
          })),
        );
      }

      // Common mistakes
      if (raw.common_mistakes.length > 0) {
        await tx.insert(commonMistakes).values(
          raw.common_mistakes.map((cm) => ({
            processId: proc.id,
            mistake: cm.mistake,
            consequence: cm.consequence ?? null,
            fix: cm.fix ?? null,
            citationQuote: cm.citation_quote ?? null,
          })),
        );
      }

      // Tools
      if (raw.tools.length > 0) {
        await tx.insert(processTools).values(
          raw.tools.map((tool) => ({
            processId: proc.id,
            toolName: tool.tool_name,
            purpose: tool.purpose ?? null,
            isRequired: tool.is_required,
            alternatives: tool.alternatives,
          })),
        );
      }

      // Metrics
      if (raw.metrics.length > 0) {
        await tx.insert(processMetrics).values(
          raw.metrics.map((m) => ({
            processId: proc.id,
            metricName: m.metric_name,
            value: m.value,
            citation: m.citation ?? null,
            verified: m.verified,
          })),
        );
      }

      // Assumptions
      if (raw.assumptions.length > 0) {
        await tx.insert(processAssumptions).values(
          raw.assumptions.map((a) => ({
            processId: proc.id,
            statement: a.statement,
            riskLevel: a.risk_level,
            yourContext: a.your_context ?? null,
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

  // 9. Log status transition
  const finalStatus = requiresReview ? 'pending_review' : 'ingested';

  await logAudit({
    eventType: 'status_change',
    entityType: 'submission',
    entityId: id,
    stage: 'ingest',
    actor: 'n8n',
    oldValue: { status: submission.status },
    newValue: { status: finalStatus },
    metadata: { processCount: totalProcesses, requiresReview },
  });

  // 10. Log Claude extraction API call
  await logApiCall({
    submissionId: id,
    stage: 'ingest',
    serviceName: 'claude_cli',
    operation: 'extraction',
    requestDurationMs: payload.metadata?.extraction_duration_ms,
    estimatedCostUsd: payload.metadata?.total_cost_usd,
    success: true,
  });

  // 10.5 Citation verification (phase 1.5) — deterministic re-check of every
  // step's citation quote against the stored transcript. Fire-and-forget:
  // verification failures downgrade confidence but never block the pipeline.
  if (finalStatus === 'ingested') {
    import('@/lib/verification/citation-verify')
      .then(({ verifySubmissionCitations }) => verifySubmissionCitations(id))
      .then((summary) =>
        console.log(
          `Citation verification for ${id}: ${summary.verified}/${summary.stepsChecked} verified`,
        ),
      )
      .catch((err) => console.error(`Citation verification failed for ${id}:`, err));
  }

  // 11. Auto-trigger ANALYZE for each extracted process
  if (finalStatus === 'ingested') {
    const { triggerProcessAnalyzeWorkflow } = await import('@/lib/n8n/trigger-analyze');
    for (const processId of persistedProcessIds) {
      try {
        await triggerProcessAnalyzeWorkflow({
          processId,
          submissionId: id,
          category: extractedProcesses[persistedProcessIds.indexOf(processId)]?.category ?? 'unknown',
        });
      } catch (err) {
        console.error(`Failed to auto-trigger analyze for process ${processId}:`, err);
      }
    }
  }

  // A processing slot just freed up — trigger next queued item(s)
  drainIngestQueue().catch((err) =>
    console.error('drainIngestQueue failed after success callback:', err),
  );

  return Response.json({
    ok: true,
    status: finalStatus,
    processCount: totalProcesses,
    processIds: persistedProcessIds,
  });
}
