import { NextRequest } from 'next/server';
import { db } from '@/lib/db/connection';
import { pipelineRetrospectives } from '@/lib/db/schema';
import { retrospectiveCallbackPayloadSchema } from '@/lib/schemas/retrospective';
import { apiError } from '@/lib/api/errors';
import { requireCallbackSecret } from '@/lib/api/callback-auth';
import { logAudit } from '@/lib/audit/log';
import { logApiCall } from '@/lib/audit/api-cost';

/**
 * Audit rows require a uuid entity_id but a failed retrospective has no row
 * to point at — use a stable namespace uuid (settings.ts precedent).
 */
const RETRO_NAMESPACE_UUID = '00000000-0000-0000-0000-00000000e274';

// ---------------------------------------------------------------------------
// POST /api/scheduler/retrospective/callback — weekly retrospective results
// from the generic Claude Phase Runner. Suggestions are stored + surfaced on
// the /health page only; they are NEVER auto-applied.
// ---------------------------------------------------------------------------
export async function POST(req: NextRequest) {
  const authFailure = requireCallbackSecret(req);
  if (authFailure) return authFailure;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return apiError('INVALID_BODY', 'Request body must be valid JSON', 400);
  }

  const parsed = retrospectiveCallbackPayloadSchema.safeParse(body);
  if (!parsed.success) {
    return apiError('VALIDATION_ERROR', 'Invalid callback payload', 400, {
      issues: parsed.error.issues,
    });
  }
  const payload = parsed.data;

  // Error payload: audit only (the weekly marker was already advanced at
  // trigger time; a failed week just produces no retrospective row).
  if (payload.error) {
    await logAudit({
      eventType: 'retrospective_failed',
      entityType: 'pipeline_retrospective',
      entityId: RETRO_NAMESPACE_UUID,
      stage: 'iterate',
      actor: 'n8n',
      metadata: { errorMessage: payload.error_message },
    });
    return Response.json({ ok: true, status: 'failed' });
  }

  const periodEnd = new Date();
  const periodStart = new Date(periodEnd.getTime() - 7 * 86_400_000);

  const [row] = await db
    .insert(pipelineRetrospectives)
    .values({
      periodStart,
      periodEnd,
      summary: payload.summary ?? null,
      suggestions: payload.suggestions,
      modelMetadata: payload.metadata ?? null,
    })
    .returning({ id: pipelineRetrospectives.id });

  await logApiCall({
    stage: 'iterate',
    serviceName: 'claude_cli',
    operation: 'retrospective',
    modelVersion: payload.metadata?.model_version,
    inputTokens: payload.metadata?.input_tokens,
    outputTokens: payload.metadata?.output_tokens,
    requestDurationMs: payload.metadata?.duration_ms,
    estimatedCostUsd: payload.metadata?.total_cost_usd,
    success: true,
  });

  await logAudit({
    eventType: 'retrospective_recorded',
    entityType: 'pipeline_retrospective',
    entityId: row.id,
    stage: 'iterate',
    actor: 'n8n',
    newValue: {
      suggestionCount: payload.suggestions.length,
      periodStart: periodStart.toISOString(),
      periodEnd: periodEnd.toISOString(),
    },
    metadata: payload.metadata,
  });

  return Response.json({ ok: true, retrospectiveId: row.id });
}
