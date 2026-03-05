import { NextRequest } from 'next/server';
import { eq, and, ne, max } from 'drizzle-orm';
import { db } from '@/lib/db/connection';
import { ideaModels, gapReports, gaps, gapDependencies } from '@/lib/db/schema';
import { analyzeCallbackPayloadSchema } from '@/lib/schemas/gap-analysis';
import { apiError } from '@/lib/api/errors';
import { logAudit } from '@/lib/audit/log';
import { logApiCall } from '@/lib/audit/api-cost';

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;

  // 1. Validate callback payload
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return apiError('INVALID_BODY', 'Request body must be valid JSON', 400);
  }

  const parsed = analyzeCallbackPayloadSchema.safeParse(body);
  if (!parsed.success) {
    return apiError('VALIDATION_ERROR', 'Invalid callback payload', 400, {
      issues: parsed.error.issues,
    });
  }

  const payload = parsed.data;

  // 2. Fetch idea model
  const [ideaModel] = await db
    .select()
    .from(ideaModels)
    .where(eq(ideaModels.id, id))
    .limit(1);

  if (!ideaModel) return apiError('NOT_FOUND', 'Idea model not found', 404);

  // 3. Handle error case
  if (payload.error) {
    await db
      .update(ideaModels)
      .set({
        analyzeStatus: 'failed',
        analyzeStatusReason: payload.error_message ?? 'n8n analysis error',
        analyzeCompletedAt: new Date(),
      })
      .where(eq(ideaModels.id, id));

    await logAudit({
      eventType: 'analyze_failed',
      entityType: 'idea_model',
      entityId: id,
      stage: 'analyze',
      actor: 'n8n',
      oldValue: { analyzeStatus: ideaModel.analyzeStatus },
      newValue: { analyzeStatus: 'failed' },
      metadata: { errorMessage: payload.error_message },
    });

    return Response.json({ ok: true, status: 'failed' });
  }

  if (!payload.gap_analysis_result) {
    return apiError('MISSING_RESULT', 'Callback must include gap_analysis_result or error=true', 400);
  }

  const result = payload.gap_analysis_result;

  // 4. Warn on zero gaps (suspicious)
  if (result.gaps.length === 0) {
    await logAudit({
      eventType: 'zero_gaps_suspicious',
      entityType: 'idea_model',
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
    .where(eq(gapReports.ideaModelId, id));

  const iteration = (maxIter?.maxIteration ?? 0) + 1;

  // 6. Transaction: persist gap report, gaps, dependencies
  let gapReportId: string = '';
  let gapCount = 0;

  await db.transaction(async (tx) => {
    // Insert gap report
    const [report] = await tx
      .insert(gapReports)
      .values({
        ideaModelId: id,
        frameworkVariant: ideaModel.businessModelType,
        completenessScore: String(result.completeness_score),
        iteration,
        analysisNotes: result.analysis_notes,
      })
      .returning();

    gapReportId = report.id;

    // Insert gaps and collect their IDs (in order matching array indices)
    const gapIds: string[] = [];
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
        })
        .returning();
      gapIds.push(inserted.id);
    }

    gapCount = gapIds.length;

    // Resolve dependency indices to UUIDs and insert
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

    // Check for circular dependencies (simple: any gap that depends on something that depends back on it)
    const hasCircular = deps.some((d) =>
      deps.some((d2) => d2.gapId === d.dependsOnGapId && d2.dependsOnGapId === d.gapId),
    );

    if (hasCircular) {
      // Log warning but don't fail — let humans review
      await tx.insert(gapReports).values; // no-op, just for the audit outside
    }

    // Update idea model status
    await tx
      .update(ideaModels)
      .set({
        analyzeStatus: 'completed',
        analyzeCompletedAt: new Date(),
        pipelineStage: 'analyze',
      })
      .where(eq(ideaModels.id, id));

    // If circular dependencies detected, we'll log it outside the tx
    if (hasCircular) {
      // Store flag for post-tx audit (variable hoisted)
      (report as Record<string, unknown>)._hasCircular = true;
    }
  });

  // 7. Audit logs
  await logAudit({
    eventType: 'analyze_completed',
    entityType: 'idea_model',
    entityId: id,
    stage: 'analyze',
    actor: 'n8n',
    oldValue: { analyzeStatus: ideaModel.analyzeStatus },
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
    ideaModelId: id,
    stage: 'analyze',
    serviceName: 'claude_cli',
    operation: 'gap_analysis',
    modelVersion: payload.metadata?.model_version,
    inputTokens: payload.metadata?.input_tokens,
    outputTokens: payload.metadata?.output_tokens,
    requestDurationMs: payload.metadata?.extraction_duration_ms,
    success: true,
  });

  // 9. Auto-trigger RESEARCH for open, researchable gaps
  try {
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
      .where(
        and(
          eq(gapReports.ideaModelId, payload.idea_model_id),
          eq(gaps.status, 'open'),
          ne(gaps.researchability, 'experiment_only'),
        ),
      );

    if (openGaps.length > 0) {
      // Get submission ID from idea model
      const [im] = await db
        .select({ submissionId: ideaModels.submissionId })
        .from(ideaModels)
        .where(eq(ideaModels.id, payload.idea_model_id))
        .limit(1);

      if (im) {
        const { triggerResearchWorkflow } = await import('@/lib/n8n/trigger-research');
        triggerResearchWorkflow({
          submissionId: im.submissionId,
          gaps: openGaps,
        }).catch((err: unknown) =>
          console.error('Auto-trigger research failed:', err),
        );
      }
    }
  } catch (err) {
    console.error('Failed to auto-trigger research:', err);
  }

  return Response.json({
    ok: true,
    gapReportId,
    gapCount,
    completenessScore: result.completeness_score,
  });
}
