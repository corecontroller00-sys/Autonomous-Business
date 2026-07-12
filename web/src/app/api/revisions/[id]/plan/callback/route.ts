import { NextRequest } from 'next/server';
import { eq } from 'drizzle-orm';
import { db } from '@/lib/db/connection';
import { revisions, projects, submissions, executionLogs } from '@/lib/db/schema';
import { planRevisionCallbackPayloadSchema } from '@/lib/schemas/plan-revision';
import { apiError } from '@/lib/api/errors';
import { requireCallbackSecret } from '@/lib/api/callback-auth';
import { logAudit } from '@/lib/audit/log';
import { logApiCall } from '@/lib/audit/api-cost';
import { recordTransition, createApprovalGate, getIdeaContext } from '@/lib/orchestrator/transitions';
import { triggerExecuteWorkflow } from '@/lib/n8n/trigger-execute';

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

  const parsed = planRevisionCallbackPayloadSchema.safeParse(body);
  if (!parsed.success) {
    return apiError('VALIDATION_ERROR', 'Invalid callback payload', 400, {
      issues: parsed.error.issues,
    });
  }

  const payload = parsed.data;

  // 2. Fetch revision, verify exists
  const [revision] = await db
    .select()
    .from(revisions)
    .where(eq(revisions.id, id))
    .limit(1);

  if (!revision) return apiError('NOT_FOUND', 'Revision not found', 404);

  // 3. Get the project to find submission
  const [project] = await db
    .select()
    .from(projects)
    .where(eq(projects.id, revision.projectId))
    .limit(1);

  if (!project) return apiError('NOT_FOUND', 'Project not found for revision', 404);

  // 4. Handle error case
  if (payload.error) {
    await db
      .update(revisions)
      .set({ status: 'failed' })
      .where(eq(revisions.id, id));

    await db
      .update(submissions)
      .set({
        status: 'failed',
        statusReason: payload.error_message ?? 'Plan revision failed',
      })
      .where(eq(submissions.id, project.submissionId));

    await logAudit({
      eventType: 'status_change',
      entityType: 'revision',
      entityId: id,
      stage: 'plan_revision',
      actor: 'n8n',
      oldValue: { status: revision.status },
      newValue: { status: 'failed' },
      metadata: { errorMessage: payload.error_message },
    });

    return Response.json({ ok: true, status: 'failed' });
  }

  // 5. Update revision with workflow JSON and assessment
  await db
    .update(revisions)
    .set({
      workflowJson: payload.workflow_json ?? null,
      automationAssessment: payload.automation_assessment ?? null,
      estimatedCostUsd: payload.estimated_cost_usd != null
        ? String(payload.estimated_cost_usd)
        : null,
      changeSummary: payload.change_summary ?? null,
      status: 'planned',
    })
    .where(eq(revisions.id, id));

  // 6. Log API call if metadata present
  if (payload.metadata) {
    await logApiCall({
      submissionId: project.submissionId,
      stage: 'plan_revision',
      serviceName: 'claude_cli',
      operation: 'plan_revision',
      modelVersion: payload.metadata.model_version,
      inputTokens: payload.metadata.input_tokens,
      outputTokens: payload.metadata.output_tokens,
      requestDurationMs: payload.metadata.duration_ms,
      estimatedCostUsd: payload.metadata.total_cost_usd,
      success: true,
    });
  }

  // 7. Log audit
  await logAudit({
    eventType: 'status_change',
    entityType: 'revision',
    entityId: id,
    stage: 'plan_revision',
    actor: 'n8n',
    oldValue: { status: revision.status },
    newValue: { status: 'planned' },
    metadata: {
      stepsAutomatable: payload.steps_automatable,
      stepsManual: payload.steps_manual,
      stepsNeedsSetup: payload.steps_needs_setup,
      estimatedCostUsd: payload.estimated_cost_usd,
    },
  });

  // 8. Record state transition
  await recordTransition(
    project.submissionId,
    1,
    'PLANNING',
    'revision_ready',
    { revisionId: id },
  );

  const stepsAutomatable = payload.steps_automatable ?? 0;

  // 9. If there are automatable steps, create an approval gate for human review.
  //    Otherwise, auto-approve and go straight to EXECUTE.
  if (stepsAutomatable > 0) {
    await createApprovalGate(project.submissionId, 'revision_approval', {
      what: 'Review and approve the planned n8n workflow before deployment',
      why: 'Workflow generated from playbook — verify automation assessment and node configuration',
      revisionId: id,
      projectId: project.id,
      playbookId: revision.playbookId,
      version: revision.version,
      stepsAutomatable,
      stepsManual: payload.steps_manual ?? 0,
      stepsNeedsSetup: payload.steps_needs_setup ?? 0,
      estimatedCostUsd: payload.estimated_cost_usd ?? 0,
    });

    return Response.json({
      ok: true,
      status: 'planned',
      revisionId: id,
      version: revision.version,
    });
  }

  // Auto-approve: no automatable steps, nothing meaningful to review
  await db
    .update(revisions)
    .set({ status: 'approved' })
    .where(eq(revisions.id, id));

  const ctx = await getIdeaContext(project.submissionId);

  const [execLog] = await db
    .insert(executionLogs)
    .values({
      playbookId: revision.playbookId,
      revisionId: id,
      iterationNumber: ctx.iterationNumber || 1,
      status: 'running',
      startedAt: new Date(),
      totalSpendUsd: '0',
      cumulativeSpendUsd: '0',
    })
    .returning();

  await db
    .update(projects)
    .set({ currentRevisionId: id, updatedAt: new Date() })
    .where(eq(projects.id, project.id));

  await db
    .update(submissions)
    .set({ status: 'executing' })
    .where(eq(submissions.id, project.submissionId));

  await recordTransition(
    project.submissionId,
    ctx.iterationNumber || 1,
    'EXECUTING',
    'revision_auto_approved',
    { revisionId: id, executionLogId: execLog.id },
  );

  await logAudit({
    eventType: 'status_change',
    entityType: 'submission',
    entityId: project.submissionId,
    stage: 'plan_revision',
    actor: 'system',
    oldValue: { status: 'planning' },
    newValue: { status: 'executing' },
    metadata: { autoApproved: true, reason: 'No automatable steps to review' },
  });

  triggerExecuteWorkflow({
    executionLogId: execLog.id,
    playbookId: revision.playbookId,
    submissionId: project.submissionId,
  }).catch((err) =>
    console.error('Failed to trigger execute after revision auto-approval:', err),
  );

  return Response.json({
    ok: true,
    status: 'auto_approved',
    revisionId: id,
    executionLogId: execLog.id,
    version: revision.version,
  });
}
