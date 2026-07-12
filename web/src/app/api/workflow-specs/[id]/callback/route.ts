import { NextRequest } from 'next/server';
import { eq } from 'drizzle-orm';
import { db } from '@/lib/db/connection';
import { workflowSpecs, workflowArtifacts } from '@/lib/db/schema';
import { apiError } from '@/lib/api/errors';
import { requireCallbackSecret } from '@/lib/api/callback-auth';
import { logAudit } from '@/lib/audit/log';
import { logApiCall } from '@/lib/audit/api-cost';
import {
  workflowGenCallbackSchema,
  reconstructWorkflowJson,
  computeNextVersion,
} from '@/lib/workflow-designer/callback';
import { validateWorkflowJson } from '@/lib/workflow-designer/validate';
import { LAST_COMPILED_PROMPT_KEY } from '@/lib/workflow-designer/types';

// ---------------------------------------------------------------------------
// POST /api/workflow-specs/[id]/callback — workflow_gen results from the
// generic Claude Phase Runner. The parser spreads the generated workflow's
// own keys (name/nodes/connections/settings) at the TOP level of the payload
// alongside spec_id/run_id/phase/metadata — reconstructWorkflowJson picks
// them back out. Result is stored as a new workflow_artifacts version; it is
// NEVER auto-imported to n8n.
// ---------------------------------------------------------------------------
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const authFailure = requireCallbackSecret(req);
  if (authFailure) return authFailure;

  const { id } = await params;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return apiError('INVALID_BODY', 'Request body must be valid JSON', 400);
  }

  const parsed = workflowGenCallbackSchema.safeParse(body);
  if (!parsed.success) {
    return apiError('VALIDATION_ERROR', 'Invalid callback payload', 400, {
      issues: parsed.error.issues,
    });
  }
  const payload = parsed.data;

  const [specRow] = await db
    .select()
    .from(workflowSpecs)
    .where(eq(workflowSpecs.id, id))
    .limit(1);
  if (!specRow) return apiError('NOT_FOUND', 'Workflow spec not found', 404);

  const metadata = payload.metadata;

  // Runner-level failure → audit only; no artifact row.
  if (payload.error) {
    await logAudit({
      eventType: 'workflow_gen_failed',
      entityType: 'workflow_spec',
      entityId: id,
      actor: 'n8n',
      metadata: { errorMessage: payload.error_message, runId: payload.run_id },
    });
    await logApiCall({
      stage: 'plan_revision',
      serviceName: 'claude_cli',
      operation: 'workflow_gen',
      modelVersion: metadata?.model_version,
      inputTokens: metadata?.input_tokens,
      outputTokens: metadata?.output_tokens,
      requestDurationMs: metadata?.duration_ms,
      estimatedCostUsd: metadata?.total_cost_usd,
      success: false,
      errorMessage: payload.error_message?.slice(0, 500),
    });
    return Response.json({ ok: true, status: 'failed' });
  }

  // Reconstruct the workflow from the top-level spread. Fail soft on
  // garbage: audit it, don't 4xx (the runner already delivered its result).
  const workflowJson = reconstructWorkflowJson(payload as Record<string, unknown>);
  if (!workflowJson) {
    await logAudit({
      eventType: 'workflow_gen_failed',
      entityType: 'workflow_spec',
      entityId: id,
      actor: 'n8n',
      metadata: {
        errorMessage: 'Callback payload contained no workflow JSON (no nodes array)',
        runId: payload.run_id,
      },
    });
    return Response.json({ ok: true, status: 'failed' });
  }

  const validation = validateWorkflowJson(workflowJson);

  // Exact compiled prompt was stashed on the spec jsonb at generate time.
  const specJson =
    specRow.spec && typeof specRow.spec === 'object'
      ? (specRow.spec as Record<string, unknown>)
      : {};
  const promptUsed =
    typeof specJson[LAST_COMPILED_PROMPT_KEY] === 'string'
      ? (specJson[LAST_COMPILED_PROMPT_KEY] as string)
      : null;

  const existing = await db
    .select({ version: workflowArtifacts.version })
    .from(workflowArtifacts)
    .where(eq(workflowArtifacts.specId, id));
  const version = computeNextVersion(existing.map((r) => r.version));

  const [artifact] = await db
    .insert(workflowArtifacts)
    .values({
      specId: id,
      version,
      workflowJson,
      validation: { valid: validation.valid, issues: validation.issues },
      promptUsed,
    })
    .returning({ id: workflowArtifacts.id });

  await logApiCall({
    stage: 'plan_revision',
    serviceName: 'claude_cli',
    operation: 'workflow_gen',
    modelVersion: metadata?.model_version,
    inputTokens: metadata?.input_tokens,
    outputTokens: metadata?.output_tokens,
    requestDurationMs: metadata?.duration_ms,
    estimatedCostUsd: metadata?.total_cost_usd,
    success: true,
  });

  await logAudit({
    eventType: 'workflow_artifact_created',
    entityType: 'workflow_artifact',
    entityId: artifact.id,
    actor: 'n8n',
    newValue: {
      specId: id,
      version,
      valid: validation.valid,
      issueCount: validation.issues.length,
      nodeCount: Array.isArray(workflowJson.nodes) ? workflowJson.nodes.length : 0,
    },
    metadata,
  });

  return Response.json({
    ok: true,
    artifactId: artifact.id,
    version,
    valid: validation.valid,
    issues: validation.issues,
  });
}
