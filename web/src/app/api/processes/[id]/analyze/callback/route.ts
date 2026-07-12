import { NextRequest } from 'next/server';
import { eq, and, ne, max } from 'drizzle-orm';
import { db } from '@/lib/db/connection';
import { submissions, processes, gapReports, gaps, gapDependencies } from '@/lib/db/schema';
import { processAnalyzeCallbackPayloadSchema } from '@/lib/schemas/gap-analysis';
import { apiError } from '@/lib/api/errors';
import { requireCallbackSecret } from '@/lib/api/callback-auth';
import { logAudit } from '@/lib/audit/log';
import { logApiCall } from '@/lib/audit/api-cost';

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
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

  const parsed = processAnalyzeCallbackPayloadSchema.safeParse(body);
  if (!parsed.success) {
    return apiError('VALIDATION_ERROR', 'Invalid callback payload', 400, {
      issues: parsed.error.issues,
    });
  }

  const payload = parsed.data;

  // 2. Fetch process
  const [process] = await db
    .select()
    .from(processes)
    .where(eq(processes.id, id))
    .limit(1);

  if (!process) return apiError('NOT_FOUND', 'Process not found', 404);

  // 3. Handle error case
  if (payload.error) {
    await db
      .update(processes)
      .set({
        analyzeStatus: 'failed',
        analyzeStatusReason: payload.error_message ?? 'n8n analysis error',
        analyzeCompletedAt: new Date(),
      })
      .where(eq(processes.id, id));

    await logAudit({
      eventType: 'analyze_failed',
      entityType: 'process',
      entityId: id,
      stage: 'analyze',
      actor: 'n8n',
      oldValue: { analyzeStatus: process.analyzeStatus },
      newValue: { analyzeStatus: 'failed' },
      metadata: { errorMessage: payload.error_message },
    });

    return Response.json({ ok: true, status: 'failed' });
  }

  if (!payload.gap_analysis_result) {
    return apiError('MISSING_RESULT', 'Callback must include gap_analysis_result or error=true', 400);
  }

  const result = payload.gap_analysis_result;

  // 4. Warn on zero gaps
  if (result.gaps.length === 0) {
    await logAudit({
      eventType: 'zero_gaps_suspicious',
      entityType: 'process',
      entityId: id,
      stage: 'analyze',
      actor: 'n8n',
      metadata: { completenessScore: result.completeness_score },
    });
  }

  // 5. Determine iteration number
  const [maxIter] = await db
    .select({ maxIteration: max(gapReports.iteration) })
    .from(gapReports)
    .where(eq(gapReports.processId, id));

  const iteration = (maxIter?.maxIteration ?? 0) + 1;

  // 6. Transaction: persist gap report, gaps, dependencies
  let gapReportId: string = '';
  let gapCount = 0;
  let gapIds: string[] = [];

  await db.transaction(async (tx) => {
    const [report] = await tx
      .insert(gapReports)
      .values({
        processId: id,
        frameworkVariant: process.category,
        completenessScore: String(result.completeness_score),
        iteration,
        analysisNotes: result.analysis_notes,
      })
      .returning();

    gapReportId = report.id;
    gapIds = [];

    for (const gap of result.gaps) {
      const [inserted] = await tx
        .insert(gaps)
        .values({
          gapReportId: report.id,
          stage: gap.stage,
          description: gap.description,
          severity: gap.severity,
          researchability: gap.researchability,
          status: 'open',
          addedBy: 'agent_2',
          gapType: gap.gap_type,
          withheldTypes: gap.withheld_types ?? null,
          impact: gap.impact ?? null,
          recommendation: gap.recommendation ?? null,
          evidenceQuote: gap.evidence_quote ?? null,
          evidenceTimestamp: gap.evidence_timestamp ?? null,
        })
        .returning();
      gapIds.push(inserted.id);
    }

    gapCount = gapIds.length;

    // Resolve dependency indices to UUIDs
    const deps: { gapId: string; dependsOnGapId: string }[] = [];
    for (let i = 0; i < result.gaps.length; i++) {
      for (const depIdx of result.gaps[i].dependencies) {
        if (depIdx >= 0 && depIdx < gapIds.length && depIdx !== i) {
          deps.push({ gapId: gapIds[i], dependsOnGapId: gapIds[depIdx] });
        }
      }
    }

    if (deps.length > 0) {
      await tx.insert(gapDependencies).values(deps);
    }

    // Update process status
    await tx
      .update(processes)
      .set({
        analyzeStatus: 'completed',
        analyzeCompletedAt: new Date(),
        pipelineStage: 'analyze',
      })
      .where(eq(processes.id, id));
  });

  // 6b. Auto-candidate library promotion (M4): fire-and-forget for
  // high-depth processes once gap persistence has succeeded.
  try {
    const { AUTO_CANDIDATE_DEPTH } = await import('@/lib/library/config');
    if (Number(process.depthScore) >= AUTO_CANDIDATE_DEPTH) {
      const { promoteProcess } = await import('@/lib/library/promote');
      promoteProcess({ processId: id, promotedBy: 'auto' }).catch((err: unknown) =>
        console.error('Auto library promotion failed:', err),
      );
    }
  } catch (err) {
    console.error('Failed to auto-promote process to library:', err);
  }

  // 6c. Library gap matching (M6): suggest reusable library processes for the
  // new gaps. Fail open — when embeddings are unavailable or matching errors,
  // matchedGapIds stays empty and the research trigger below is unchanged.
  let matchedGapIds: string[] = [];
  try {
    const { matchGapsToLibrary } = await import('@/lib/library/match');
    const matchResults = await matchGapsToLibrary(gapIds);
    matchedGapIds = matchResults.filter((r) => r.matchCount > 0).map((r) => r.gapId);

    const createdMatchIds = matchResults.flatMap((r) => r.matchIds);
    if (createdMatchIds.length > 0) {
      // Fire-and-forget LLM fit assessment for newly created matches.
      const { assessMatchFit } = await import('@/lib/library/fit-assessment');
      assessMatchFit(createdMatchIds).catch((err: unknown) =>
        console.error('Library match fit assessment failed:', err),
      );
    }
  } catch (err) {
    console.error('Library gap matching failed:', err);
    matchedGapIds = [];
  }

  // 7. Audit log
  await logAudit({
    eventType: 'analyze_completed',
    entityType: 'process',
    entityId: id,
    stage: 'analyze',
    actor: 'n8n',
    oldValue: { analyzeStatus: process.analyzeStatus },
    newValue: { analyzeStatus: 'completed' },
    metadata: {
      gapReportId,
      gapCount,
      completenessScore: result.completeness_score,
      iteration,
    },
  });

  // 8. Log API cost
  await logApiCall({
    submissionId: process.submissionId,
    stage: 'analyze',
    serviceName: 'claude_cli',
    operation: 'gap_analysis',
    modelVersion: payload.metadata?.model_version,
    inputTokens: payload.metadata?.input_tokens,
    outputTokens: payload.metadata?.output_tokens,
    requestDurationMs: payload.metadata?.extraction_duration_ms,
    estimatedCostUsd: payload.metadata?.total_cost_usd,
    success: true,
  });

  // 9+10. When ALL processes for this submission are analyzed: advance the
  // submission and trigger RESEARCH ONCE, submission-wide.
  //
  // Research used to fire per-process — for a 6-process video that launched
  // six identical 50-turn research runs (the prompt is submission-level).
  // The atomic status update below makes exactly one callback the trigger.
  try {
    const siblings = await db
      .select({ id: processes.id, analyzeStatus: processes.analyzeStatus })
      .from(processes)
      .where(eq(processes.submissionId, process.submissionId));

    const allCompleted = siblings.every((s) => s.analyzeStatus === 'completed');

    if (allCompleted) {
      // Atomic guard: only the callback that flips ingested→analyzed
      // proceeds to trigger research (concurrent last-callbacks race here).
      const advanced = await db
        .update(submissions)
        .set({ status: 'analyzed' })
        .where(
          and(
            eq(submissions.id, process.submissionId),
            eq(submissions.status, 'ingested'),
          ),
        )
        .returning({ id: submissions.id });

      if (advanced.length > 0) {
        await logAudit({
          eventType: 'status_change',
          entityType: 'submission',
          entityId: process.submissionId,
          stage: 'analyze',
          actor: 'system',
          oldValue: { status: 'ingested' },
          newValue: { status: 'analyzed' },
          metadata: { processCount: siblings.length },
        });

        // Submission-wide open researchable gaps, minus library-matched ones
        // (those wait for a human accept/reject instead).
        const openGaps = await db
          .select({
            id: gaps.id,
            stage: gaps.stage,
            description: gaps.description,
            severity: gaps.severity,
            researchability: gaps.researchability,
          })
          .from(gaps)
          .innerJoin(gapReports, eq(gaps.gapReportId, gapReports.id))
          .innerJoin(processes, eq(gapReports.processId, processes.id))
          .where(
            and(
              eq(processes.submissionId, process.submissionId),
              eq(gaps.status, 'open'),
              ne(gaps.researchability, 'experiment_only'),
            ),
          );

        const matchedSet = new Set(matchedGapIds);
        const unmatchedGaps = openGaps.filter((g) => !matchedSet.has(g.id));

        if (openGaps.length > 0 && unmatchedGaps.length === 0) {
          await logAudit({
            eventType: 'research_gated_by_library',
            entityType: 'submission',
            entityId: process.submissionId,
            stage: 'analyze',
            actor: 'system',
            metadata: {
              openGapCount: openGaps.length,
              matchedGapCount: matchedGapIds.length,
            },
          });
        } else if (unmatchedGaps.length > 0) {
          const { triggerResearchWorkflow } = await import('@/lib/n8n/trigger-research');
          triggerResearchWorkflow({
            submissionId: process.submissionId,
            gaps: unmatchedGaps,
          }).catch((err: unknown) =>
            console.error('Auto-trigger research failed:', err),
          );
        }
      }
    }
  } catch (err) {
    console.error('Failed to advance submission / trigger research:', err);
  }

  return Response.json({
    ok: true,
    gapReportId,
    gapCount,
    completenessScore: result.completeness_score,
  });
}
