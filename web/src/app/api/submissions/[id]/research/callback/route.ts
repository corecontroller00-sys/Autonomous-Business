import { NextRequest } from 'next/server';
import { eq, and, ne } from 'drizzle-orm';
import { db } from '@/lib/db/connection';
import {
  submissions,
  researchDossiers,
  researchSources,
  sourceConflicts,
  gaps,
  gapReports,
  processes,
} from '@/lib/db/schema';
import { researchCallbackPayloadSchema } from '@/lib/schemas/research';
import { apiError } from '@/lib/api/errors';
import { requireCallbackSecret } from '@/lib/api/callback-auth';
import { logAudit } from '@/lib/audit/log';
import { logApiCall } from '@/lib/audit/api-cost';
import { recordTransition } from '@/lib/orchestrator/transitions';

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const authFailure = requireCallbackSecret(req);
  if (authFailure) return authFailure;

  // 1. Parse and validate body
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return apiError('INVALID_BODY', 'Request body must be valid JSON', 400);
  }

  const parsed = researchCallbackPayloadSchema.safeParse(body);
  if (!parsed.success) {
    return apiError('VALIDATION_ERROR', 'Invalid callback payload', 400, {
      issues: parsed.error.issues,
    });
  }

  const payload = parsed.data;

  // 2. Fetch submission, verify exists
  const [submission] = await db
    .select()
    .from(submissions)
    .where(eq(submissions.id, id))
    .limit(1);

  if (!submission) return apiError('NOT_FOUND', 'Submission not found', 404);

  // 3. Handle error case
  if (payload.error) {
    await db
      .update(submissions)
      .set({
        status: 'failed',
        statusReason: payload.error_message ?? 'n8n research error',
        processingCompletedAt: new Date(),
      })
      .where(eq(submissions.id, id));

    await logAudit({
      eventType: 'status_change',
      entityType: 'submission',
      entityId: id,
      stage: 'research',
      actor: 'n8n',
      oldValue: { status: submission.status },
      newValue: { status: 'failed' },
      metadata: { errorMessage: payload.error_message },
    });

    return Response.json({ ok: true, status: 'failed' });
  }

  // 3.5 Claude echoes gap ids back in each dossier and occasionally mangles
  // one. A single bad id used to roll back the ENTIRE research transaction
  // (FK violation) and silently lose every dossier. Validate against this
  // submission's real gap ids and skip-with-audit instead.
  const validGapRows = await db
    .select({ id: gaps.id })
    .from(gaps)
    .innerJoin(gapReports, eq(gaps.gapReportId, gapReports.id))
    .innerJoin(processes, eq(gapReports.processId, processes.id))
    .where(eq(processes.submissionId, id));
  const validGapIds = new Set(validGapRows.map((g) => g.id));

  const invalidDossiers = payload.dossiers.filter((d) => !validGapIds.has(d.gap_id));
  const dossiersToPersist = payload.dossiers.filter((d) => validGapIds.has(d.gap_id));

  if (invalidDossiers.length > 0) {
    await logAudit({
      eventType: 'research_dossiers_skipped',
      entityType: 'submission',
      entityId: id,
      stage: 'research',
      actor: 'n8n',
      metadata: {
        reason: 'gap_id not found for this submission (bad echo from model)',
        skippedGapIds: invalidDossiers.map((d) => d.gap_id),
        persistedCount: dossiersToPersist.length,
      },
    });
  }

  // 4. Transaction: persist all dossiers, sources, conflicts, and update gap statuses
  await db.transaction(async (tx) => {
    for (const dossier of dossiersToPersist) {
      // Map overall_coverage from Zod schema to DB enum (coverageLevelEnum: full|partial|tangential|none)
      const coverageMap: Record<string, 'full' | 'partial' | 'tangential' | 'none'> = {
        full: 'full',
        partial: 'partial',
        minimal: 'tangential',
        none: 'none',
      };
      const dbCoverage = coverageMap[dossier.overall_coverage] ?? 'partial';

      // Insert research dossier
      const [insertedDossier] = await tx
        .insert(researchDossiers)
        .values({
          gapId: dossier.gap_id,
          status: 'completed',
          timeSpentSeconds: dossier.time_spent_seconds ?? null,
          synthesisNotes: dossier.synthesis_notes ?? null,
          overallCoverage: dbCoverage,
        })
        .returning();

      // Insert sources and track their IDs (in order)
      const insertedSourceIds: string[] = [];
      for (const source of dossier.sources) {
        const [insertedSource] = await tx
          .insert(researchSources)
          .values({
            dossierId: insertedDossier.id,
            url: source.url,
            creator: source.creator ?? null,
            platform: source.platform,
            relevantExcerpt: source.relevant_excerpt ?? null,
            credibilityScore: String(source.credibility_score),
            credibilityBreakdown: source.credibility_breakdown,
            gapCoverage: source.gap_coverage,
          })
          .returning();
        insertedSourceIds.push(insertedSource.id);
      }

      // Insert conflicts using source indices to resolve IDs
      for (const conflict of dossier.conflicts) {
        const sourceAId = insertedSourceIds[conflict.source_a_index];
        const sourceBId = insertedSourceIds[conflict.source_b_index];
        if (sourceAId && sourceBId) {
          await tx.insert(sourceConflicts).values({
            dossierId: insertedDossier.id,
            sourceAId,
            sourceBId,
            description: conflict.description,
            resolution: conflict.resolution,
          });
        }
      }

      // Update gap status based on overall coverage
      let newGapStatus: 'researched' | 'partially_researched' | 'open';
      switch (dossier.overall_coverage) {
        case 'full':
          newGapStatus = 'researched';
          break;
        case 'partial':
          newGapStatus = 'partially_researched';
          break;
        case 'none':
          newGapStatus = 'open';
          break;
        default:
          // 'minimal' or any other value
          newGapStatus = 'partially_researched';
          break;
      }

      await tx
        .update(gaps)
        .set({ status: newGapStatus })
        .where(eq(gaps.id, dossier.gap_id));
    }
  });

  // 5. Atomically update submission status to 'researched' — only if not already there.
  //    Multiple RESEARCH callbacks may arrive concurrently; only the first should trigger SYNTHESIZE.
  const updated = await db
    .update(submissions)
    .set({
      status: 'researched',
      processingCompletedAt: new Date(),
    })
    .where(and(eq(submissions.id, id), ne(submissions.status, 'researched')))
    .returning({ id: submissions.id });

  const isFirstToComplete = updated.length > 0;

  // 6. Log API call if metadata present
  if (payload.metadata) {
    await logApiCall({
      submissionId: id,
      stage: 'research',
      serviceName: 'claude_cli',
      operation: 'research',
      modelVersion: payload.metadata.model_version,
      inputTokens: payload.metadata.input_tokens,
      outputTokens: payload.metadata.output_tokens,
      requestDurationMs: payload.metadata.extraction_duration_ms,
      estimatedCostUsd: payload.metadata.total_cost_usd,
      success: true,
    });
  }

  // 7. Log audit (status_change) — only on first transition
  if (isFirstToComplete) {
    await logAudit({
      eventType: 'status_change',
      entityType: 'submission',
      entityId: id,
      stage: 'research',
      actor: 'n8n',
      oldValue: { status: submission.status },
      newValue: { status: 'researched' },
      metadata: { dossierCount: dossiersToPersist.length, skippedCount: invalidDossiers.length },
    });

    // 8. Record state transition
    await recordTransition(id, 1, 'RESEARCHED', 'research_complete');

    // 9. Auto-trigger SYNTHESIZE — only once
    try {
      const { triggerSynthesizeWorkflow } = await import('@/lib/n8n/trigger-synthesize');
      triggerSynthesizeWorkflow({ submissionId: id }).catch((err: unknown) =>
        console.error('Auto-trigger synthesize failed:', err),
      );
    } catch (err) {
      console.error('Failed to auto-trigger synthesize:', err);
    }
  }

  return Response.json({ ok: true, status: 'researched' });
}
