import { NextRequest } from 'next/server';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { db } from '@/lib/db/connection';
import {
  submissions,
  executionPlaybooks,
  playbookSteps,
  playbookExperiments,
  gapLibraryMatches,
  gaps,
  gapReports,
  processes,
  libraryProcesses,
} from '@/lib/db/schema';
import { synthesizeCallbackPayloadSchema, type PlaybookStep } from '@/lib/schemas/synthesize';
import { apiError } from '@/lib/api/errors';
import { requireCallbackSecret } from '@/lib/api/callback-auth';
import { logAudit } from '@/lib/audit/log';
import { logApiCall } from '@/lib/audit/api-cost';
import { recordTransition, createApprovalGate } from '@/lib/orchestrator/transitions';

// ---------------------------------------------------------------------------
// POST /api/submissions/[id]/synthesize/callback — receive playbook from n8n
// ---------------------------------------------------------------------------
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

  const parsed = synthesizeCallbackPayloadSchema.safeParse(body);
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
        statusReason: payload.error_message ?? 'n8n synthesize error',
        processingCompletedAt: new Date(),
      })
      .where(eq(submissions.id, id));

    await logAudit({
      eventType: 'status_change',
      entityType: 'submission',
      entityId: id,
      stage: 'synthesize',
      actor: 'n8n',
      oldValue: { status: submission.status },
      newValue: { status: 'failed' },
      metadata: { errorMessage: payload.error_message },
    });

    return Response.json({ ok: true, status: 'failed' });
  }

  // M6 provenance: library process ids from this submission's ACCEPTED
  // gap→library matches. Steps claiming a library origin outside this set
  // have their library_process_id silently dropped.
  const acceptedMatchRows = await db
    .select({ libraryProcessId: gapLibraryMatches.libraryProcessId })
    .from(gapLibraryMatches)
    .innerJoin(gaps, eq(gapLibraryMatches.gapId, gaps.id))
    .innerJoin(gapReports, eq(gaps.gapReportId, gapReports.id))
    .innerJoin(processes, eq(gapReports.processId, processes.id))
    .where(and(eq(processes.submissionId, id), eq(gapLibraryMatches.status, 'accepted')));

  const acceptedLibraryIds = new Set(acceptedMatchRows.map((r) => r.libraryProcessId));

  /** Provenance fields for a playbook step (validated against accepted matches). */
  function stepProvenance(step: PlaybookStep): {
    sourceType: 'source_video' | 'library' | 'research' | 'synthesized' | null;
    libraryProcessId: string | null;
  } {
    const libId = step.origin?.library_process_id ?? null;
    return {
      sourceType: step.origin?.type ?? null,
      libraryProcessId: libId && acceptedLibraryIds.has(libId) ? libId : null,
    };
  }

  // Track created playbook IDs for response and approval gate
  const createdPlaybookIds: string[] = [];
  let totalEstimatedCost = 0;
  let nextVersion = 0;
  let duplicate = false;

  // 4+5. Transaction: advisory lock serializes concurrent callbacks for this
  // submission, so the version computation and the duplicate check are safe.
  // (Re-delivered callbacks used to race the MAX(version)+1 read and insert
  // duplicate playbooks + approval gates.)
  await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${id}))`);

    // Duplicate guard: a callback for this round already completed. Iteration
    // re-synthesis is unaffected — the submission is 'diagnosed' at that point
    // (the iteration gate deliberately does not set 'synthesized').
    const [current] = await tx
      .select({ status: submissions.status })
      .from(submissions)
      .where(eq(submissions.id, id))
      .limit(1);
    if (current?.status === 'synthesized') {
      duplicate = true;
      return;
    }

    const maxVersionResult = await tx
      .select({
        maxVersion: sql<number>`COALESCE(MAX(${executionPlaybooks.version}), 0)`,
      })
      .from(executionPlaybooks)
      .where(eq(executionPlaybooks.submissionId, id));

    nextVersion = (maxVersionResult[0]?.maxVersion ?? 0) + 1;

    if (payload.experiment) {
      // --- Experiment path: create experiment + variant playbooks ---
      const [experiment] = await tx
        .insert(playbookExperiments)
        .values({
          submissionId: id,
          iterationNumber: 1,
          testVariable: payload.experiment.test_variable,
          hypothesis: payload.experiment.hypothesis ?? null,
        })
        .returning();

      for (const variant of payload.experiment.variants) {
        const pb = variant.playbook;

        const [insertedPlaybook] = await tx
          .insert(executionPlaybooks)
          .values({
            submissionId: id,
            experimentId: experiment.id,
            variantLabel: variant.variant_label,
            variantDiff: variant.variant_diff,
            version: nextVersion,
            mvt: pb.mvt,
            budgetCapUsd: String(pb.budget_cap_usd),
            timeBudgetDays: pb.time_budget_days,
            abandonCriteria: pb.abandon_criteria,
            changeSummary: pb.change_summary ?? null,
            status: 'pending_approval',
          })
          .returning();

        createdPlaybookIds.push(insertedPlaybook.id);

        // Insert steps
        let stepCost = 0;
        for (const step of pb.steps) {
          await tx.insert(playbookSteps).values({
            playbookId: insertedPlaybook.id,
            stepNumber: step.step_number,
            action: step.action,
            toolsRequired: step.tools_required,
            automationTier: step.automation_tier,
            successCriteria: step.success_criteria ?? null,
            estimatedCostUsd: String(step.estimated_cost_usd),
            estimatedHours: step.estimated_hours != null ? String(step.estimated_hours) : null,
            fallback: step.fallback ?? null,
            dependencies: step.dependencies, // stored as step_numbers in jsonb
            dataHandling: step.data_handling,
            ...stepProvenance(step),
          });
          stepCost += step.estimated_cost_usd;
        }
        totalEstimatedCost += stepCost;
      }
    } else if (payload.playbook) {
      // --- Single playbook path (no experiment) ---
      const pb = payload.playbook;

      const [insertedPlaybook] = await tx
        .insert(executionPlaybooks)
        .values({
          submissionId: id,
          version: nextVersion,
          mvt: pb.mvt,
          budgetCapUsd: String(pb.budget_cap_usd),
          timeBudgetDays: pb.time_budget_days,
          abandonCriteria: pb.abandon_criteria,
          changeSummary: pb.change_summary ?? null,
          status: 'pending_approval',
        })
        .returning();

      createdPlaybookIds.push(insertedPlaybook.id);

      // Insert steps
      for (const step of pb.steps) {
        await tx.insert(playbookSteps).values({
          playbookId: insertedPlaybook.id,
          stepNumber: step.step_number,
          action: step.action,
          toolsRequired: step.tools_required,
          automationTier: step.automation_tier,
          successCriteria: step.success_criteria ?? null,
          estimatedCostUsd: String(step.estimated_cost_usd),
          estimatedHours: step.estimated_hours != null ? String(step.estimated_hours) : null,
          fallback: step.fallback ?? null,
          dependencies: step.dependencies, // stored as step_numbers in jsonb
          dataHandling: step.data_handling,
          ...stepProvenance(step),
        });
        totalEstimatedCost += step.estimated_cost_usd;
      }
    }
  });

  if (duplicate) {
    return Response.json({ ok: true, status: 'synthesized', duplicate: true });
  }

  // 6. Update submission status to 'synthesized'.
  const isFirstToComplete = createdPlaybookIds.length > 0;

  if (isFirstToComplete) {
    await db
      .update(submissions)
      .set({
        status: 'synthesized',
        processingCompletedAt: new Date(),
      })
      .where(eq(submissions.id, id));

    // M6: accepted library matches were applied to this playbook. Mark them
    // and bump usage counters (fail-open — never fail the callback).
    if (acceptedLibraryIds.size > 0) {
      try {
        const primaryPlaybookId = createdPlaybookIds[0];
        const applied = await db
          .update(gapLibraryMatches)
          .set({ status: 'applied', appliedPlaybookId: primaryPlaybookId })
          .where(
            and(
              inArray(gapLibraryMatches.libraryProcessId, [...acceptedLibraryIds]),
              eq(gapLibraryMatches.status, 'accepted'),
              inArray(
                gapLibraryMatches.gapId,
                db
                  .select({ id: gaps.id })
                  .from(gaps)
                  .innerJoin(gapReports, eq(gaps.gapReportId, gapReports.id))
                  .innerJoin(processes, eq(gapReports.processId, processes.id))
                  .where(eq(processes.submissionId, id)),
              ),
            ),
          )
          .returning({ libraryProcessId: gapLibraryMatches.libraryProcessId });

        const appliedLibraryIds = [...new Set(applied.map((m) => m.libraryProcessId))];
        if (appliedLibraryIds.length > 0) {
          await db
            .update(libraryProcesses)
            .set({
              timesApplied: sql`${libraryProcesses.timesApplied} + 1`,
              updatedAt: sql`now()`,
            })
            .where(inArray(libraryProcesses.id, appliedLibraryIds));
        }
      } catch (err) {
        console.error('Failed to mark library matches applied:', err);
      }
    }
  }

  // 7. Log API call if metadata present
  if (payload.metadata) {
    await logApiCall({
      submissionId: id,
      stage: 'synthesize',
      serviceName: 'claude_cli',
      operation: 'synthesize',
      modelVersion: payload.metadata.model_version,
      inputTokens: payload.metadata.input_tokens,
      outputTokens: payload.metadata.output_tokens,
      requestDurationMs: payload.metadata.extraction_duration_ms,
      estimatedCostUsd: payload.metadata.total_cost_usd,
      success: true,
    });
  }

  // 8-10: Only run state transition, audit, and approval gate on first callback
  if (isFirstToComplete) {
    await logAudit({
      eventType: 'status_change',
      entityType: 'submission',
      entityId: id,
      stage: 'synthesize',
      actor: 'n8n',
      oldValue: { status: submission.status },
      newValue: { status: 'synthesized' },
      metadata: {
        playbookCount: createdPlaybookIds.length,
        version: nextVersion,
        isExperiment: !!payload.experiment,
      },
    });

    await recordTransition(id, nextVersion, 'SYNTHESIZED', 'synthesize_complete');

    await createApprovalGate(id, 'playbook_approval', {
      what: 'Review and approve execution playbook',
      why: 'Playbook generated from research',
      cost: totalEstimatedCost,
      playbookIds: createdPlaybookIds,
      version: nextVersion,
      isExperiment: !!payload.experiment,
    });
  }

  return Response.json({
    ok: true,
    status: 'synthesized',
    playbookIds: createdPlaybookIds,
    version: nextVersion,
  });
}
