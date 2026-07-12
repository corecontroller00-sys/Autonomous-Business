import { NextRequest } from 'next/server';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '@/lib/db/connection';
import { libraryProcesses, submissions, sourceDocuments } from '@/lib/db/schema';
import { apiError } from '@/lib/api/errors';
import { logAudit } from '@/lib/audit/log';
import { setLibraryStatus } from '@/lib/library/promote';

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;

  const [row] = await db
    .select({
      libraryProcess: libraryProcesses,
      sourceUrl: submissions.url,
    })
    .from(libraryProcesses)
    .leftJoin(submissions, eq(libraryProcesses.sourceSubmissionId, submissions.id))
    .where(eq(libraryProcesses.id, id))
    .limit(1);

  if (!row) return apiError('NOT_FOUND', 'Library process not found', 404);

  const [doc] = await db
    .select({ title: sourceDocuments.title, channelName: sourceDocuments.channelName })
    .from(sourceDocuments)
    .where(eq(sourceDocuments.submissionId, row.libraryProcess.sourceSubmissionId))
    .limit(1);

  return Response.json({
    ...row.libraryProcess,
    sourceUrl: row.sourceUrl,
    sourceTitle: doc?.title ?? null,
    sourceChannel: doc?.channelName ?? null,
  });
}

const patchBodySchema = z
  .object({
    status: z.enum(['candidate', 'validated', 'proven', 'archived']).optional(),
    curator_notes: z.string().max(2000).nullable().optional(),
    business_function: z.string().optional(),
    n8n_workflow_id: z.string().nullable().optional(),
  })
  .refine(
    (v) =>
      v.status !== undefined ||
      v.curator_notes !== undefined ||
      v.business_function !== undefined ||
      v.n8n_workflow_id !== undefined,
    { message: 'At least one field must be provided' },
  );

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

  const parsed = patchBodySchema.safeParse(body);
  if (!parsed.success) {
    return apiError('VALIDATION_ERROR', 'Invalid patch payload', 400, {
      issues: parsed.error.issues,
    });
  }

  const [existing] = await db
    .select()
    .from(libraryProcesses)
    .where(eq(libraryProcesses.id, id))
    .limit(1);

  if (!existing) return apiError('NOT_FOUND', 'Library process not found', 404);

  const patch = parsed.data;

  // Status transitions go through setLibraryStatus (separately audit-logged).
  if (patch.status && patch.status !== existing.status) {
    await setLibraryStatus(id, patch.status, 'human');
  }

  const fieldUpdates: Partial<typeof libraryProcesses.$inferInsert> = {};
  if (patch.curator_notes !== undefined) fieldUpdates.curatorNotes = patch.curator_notes;
  if (patch.business_function !== undefined) fieldUpdates.businessFunction = patch.business_function;
  if (patch.n8n_workflow_id !== undefined) fieldUpdates.n8nWorkflowId = patch.n8n_workflow_id;

  if (Object.keys(fieldUpdates).length > 0) {
    try {
      await db
        .update(libraryProcesses)
        .set({ ...fieldUpdates, updatedAt: new Date() })
        .where(eq(libraryProcesses.id, id));
    } catch (err) {
      // FK violation on business_function → invalid id
      const message = err instanceof Error ? err.message : String(err);
      if (message.includes('business_functions')) {
        return apiError('INVALID_BUSINESS_FUNCTION', 'Unknown business function id', 400);
      }
      throw err;
    }

    await logAudit({
      eventType: 'library_updated',
      entityType: 'library_process',
      entityId: id,
      actor: 'human',
      oldValue: {
        curatorNotes: existing.curatorNotes,
        businessFunction: existing.businessFunction,
        n8nWorkflowId: existing.n8nWorkflowId,
      },
      newValue: fieldUpdates as Record<string, unknown>,
    });
  }

  const [updated] = await db
    .select()
    .from(libraryProcesses)
    .where(eq(libraryProcesses.id, id))
    .limit(1);

  return Response.json({ ok: true, libraryProcess: updated });
}
