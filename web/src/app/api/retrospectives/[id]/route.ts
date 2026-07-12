import { NextRequest } from 'next/server';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '@/lib/db/connection';
import { pipelineRetrospectives } from '@/lib/db/schema';
import { apiError } from '@/lib/api/errors';
import { logAudit } from '@/lib/audit/log';

const patchSchema = z.object({
  status: z.enum(['acknowledged', 'dismissed']),
});

// ---------------------------------------------------------------------------
// PATCH /api/retrospectives/[id] — acknowledge or dismiss a retrospective
// ---------------------------------------------------------------------------
export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return apiError('INVALID_BODY', 'Request body must be valid JSON', 400);
  }

  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) {
    return apiError('VALIDATION_ERROR', 'status must be acknowledged or dismissed', 400, {
      issues: parsed.error.issues,
    });
  }

  const [row] = await db
    .update(pipelineRetrospectives)
    .set({ status: parsed.data.status })
    .where(eq(pipelineRetrospectives.id, id))
    .returning();

  if (!row) return apiError('NOT_FOUND', 'Retrospective not found', 404);

  await logAudit({
    eventType: 'retrospective_status_changed',
    entityType: 'pipeline_retrospective',
    entityId: id,
    stage: 'iterate',
    actor: 'human',
    newValue: { status: parsed.data.status },
  });

  return Response.json({ retrospective: row });
}
