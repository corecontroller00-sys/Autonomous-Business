import { NextRequest } from 'next/server';
import { eq } from 'drizzle-orm';
import { db } from '@/lib/db/connection';
import {
  submissions,
  researchDossiers,
  researchSources,
  sourceConflicts,
  gaps,
} from '@/lib/db/schema';
import { researchCallbackPayloadSchema } from '@/lib/schemas/research';
import { apiError } from '@/lib/api/errors';
import { logAudit } from '@/lib/audit/log';
import { logApiCall } from '@/lib/audit/api-cost';
import { recordTransition } from '@/lib/orchestrator/transitions';

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;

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

  // 4. Transaction: persist all dossiers, sources, conflicts, and update gap statuses
  await db.transaction(async (tx) => {
    for (const dossier of payload.dossiers) {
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

  // 5. Update submission status to 'researched'
  await db
    .update(submissions)
    .set({
      status: 'researched',
      processingCompletedAt: new Date(),
    })
    .where(eq(submissions.id, id));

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
      success: true,
    });
  }

  // 7. Log audit (status_change)
  await logAudit({
    eventType: 'status_change',
    entityType: 'submission',
    entityId: id,
    stage: 'research',
    actor: 'n8n',
    oldValue: { status: submission.status },
    newValue: { status: 'researched' },
    metadata: { dossierCount: payload.dossiers.length },
  });

  // 8. Record state transition
  await recordTransition(id, 1, 'RESEARCHED', 'research_complete');

  // 9. Auto-trigger SYNTHESIZE (dynamic import so it doesn't break if the trigger module doesn't exist yet)
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = await (Function('return import("@/lib/n8n/trigger-synthesize")')() as Promise<
      { triggerSynthesizeWorkflow?: (params: { submissionId: string }) => Promise<unknown> }
    >).catch(() => null);
    if (mod?.triggerSynthesizeWorkflow) {
      mod.triggerSynthesizeWorkflow({ submissionId: id }).catch((err: unknown) =>
        console.error('Auto-trigger synthesize failed:', err),
      );
    }
  } catch {
    // Swallow — synthesize trigger not yet implemented
  }

  return Response.json({ ok: true, status: 'researched' });
}
