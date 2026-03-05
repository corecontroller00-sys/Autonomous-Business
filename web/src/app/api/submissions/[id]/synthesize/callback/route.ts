import { NextRequest } from 'next/server';
import { eq, sql } from 'drizzle-orm';
import { db } from '@/lib/db/connection';
import {
  submissions,
  executionPlaybooks,
  playbookSteps,
  playbookExperiments,
} from '@/lib/db/schema';
import { synthesizeCallbackPayloadSchema } from '@/lib/schemas/synthesize';
import { apiError } from '@/lib/api/errors';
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

  // 4. Get current max version for this submission's playbooks
  const maxVersionResult = await db
    .select({
      maxVersion: sql<number>`COALESCE(MAX(${executionPlaybooks.version}), 0)`,
    })
    .from(executionPlaybooks)
    .where(eq(executionPlaybooks.submissionId, id));

  const nextVersion = (maxVersionResult[0]?.maxVersion ?? 0) + 1;

  // Track created playbook IDs for response and approval gate
  const createdPlaybookIds: string[] = [];
  let totalEstimatedCost = 0;

  // 5. Transaction: persist playbook(s) and steps
  await db.transaction(async (tx) => {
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
        });
        totalEstimatedCost += step.estimated_cost_usd;
      }
    }
  });

  // 6. Update submission status to 'synthesized'
  await db
    .update(submissions)
    .set({
      status: 'synthesized',
      processingCompletedAt: new Date(),
    })
    .where(eq(submissions.id, id));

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
      success: true,
    });
  }

  // 8. Log audit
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

  // 9. Record state transition
  await recordTransition(id, 1, 'SYNTHESIZED', 'synthesize_complete');

  // 10. Create approval gate
  await createApprovalGate(id, 'playbook_approval', {
    what: 'Review and approve execution playbook',
    why: 'Playbook generated from research',
    cost: totalEstimatedCost,
    playbookIds: createdPlaybookIds,
    version: nextVersion,
    isExperiment: !!payload.experiment,
  });

  return Response.json({
    ok: true,
    status: 'synthesized',
    playbookIds: createdPlaybookIds,
    version: nextVersion,
  });
}
