import { NextRequest } from 'next/server';
import { z } from 'zod';
import { db } from '@/lib/db/connection';
import { n8nWorkflowRuns } from '@/lib/db/schema';
import { apiError } from '@/lib/api/errors';
import { requireCallbackSecret } from '@/lib/api/callback-auth';

/**
 * Internal endpoint replacing the n8n "Log n8n Run" Postgres nodes.
 * Called by pipeline workflows at the end of a run (success or failure).
 */
const n8nRunSchema = z.object({
  workflow_name: z.string().min(1),
  workflow_id: z.string().optional(),
  execution_id: z.string().optional(),
  stage: z.enum([
    'ingest',
    'analyze',
    'research',
    'synthesize',
    'plan_revision',
    'execute',
    'monitor',
    'diagnose',
    'iterate',
  ]),
  status: z.enum(['success', 'failed']),
  submission_id: z.string().uuid().optional(),
  entity_id: z.string().uuid().optional(),
  error_message: z.string().optional(),
  duration_ms: z.number().int().nonnegative().optional(),
});

export async function POST(req: NextRequest) {
  const authFailure = requireCallbackSecret(req);
  if (authFailure) return authFailure;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return apiError('INVALID_BODY', 'Request body must be valid JSON', 400);
  }

  const parsed = n8nRunSchema.safeParse(body);
  if (!parsed.success) {
    return apiError('VALIDATION_ERROR', 'Invalid n8n run payload', 400, {
      issues: parsed.error.issues,
    });
  }

  const payload = parsed.data;
  const now = new Date();

  const [run] = await db
    .insert(n8nWorkflowRuns)
    .values({
      submissionId: payload.submission_id ?? null,
      stage: payload.stage,
      n8nWorkflowId: payload.workflow_id ?? payload.workflow_name,
      n8nWorkflowName: payload.workflow_name,
      n8nExecutionId: payload.execution_id ?? 'unknown',
      status: payload.status,
      // Runs are logged at completion; back-compute startedAt when a duration is given
      startedAt:
        payload.duration_ms != null ? new Date(now.getTime() - payload.duration_ms) : now,
      completedAt: now,
      errorMessage: payload.error_message ?? null,
      // entity_id is stage-dependent (process, playbook, execution log, ...) so it
      // is kept in metadata rather than forced into a specific FK column
      metadata:
        payload.entity_id != null || payload.duration_ms != null
          ? {
              ...(payload.entity_id != null ? { entity_id: payload.entity_id } : {}),
              ...(payload.duration_ms != null ? { duration_ms: payload.duration_ms } : {}),
            }
          : null,
    })
    .returning({ id: n8nWorkflowRuns.id });

  return Response.json({ ok: true, id: run.id });
}
