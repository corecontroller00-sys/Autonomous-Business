import { NextRequest } from 'next/server';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '@/lib/db/connection';
import { knowledgeCollections } from '@/lib/db/schema';
import { apiError } from '@/lib/api/errors';
import { logAudit } from '@/lib/audit/log';
import { isUniqueViolation } from '@/lib/db/pg-errors';

const renameSchema = z.object({
  name: z.string().trim().min(1).max(120),
});

// ---------------------------------------------------------------------------
// PATCH /api/knowledge/collections/[id] — rename a collection.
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

  const parsed = renameSchema.safeParse(body);
  if (!parsed.success) {
    return apiError('VALIDATION_ERROR', 'Invalid rename payload', 400, {
      issues: parsed.error.issues,
    });
  }

  const [existing] = await db
    .select()
    .from(knowledgeCollections)
    .where(eq(knowledgeCollections.id, id))
    .limit(1);
  if (!existing) return apiError('NOT_FOUND', 'Collection not found', 404);

  try {
    const [row] = await db
      .update(knowledgeCollections)
      .set({ name: parsed.data.name, updatedAt: new Date() })
      .where(eq(knowledgeCollections.id, id))
      .returning();

    await logAudit({
      eventType: 'knowledge_collection_renamed',
      entityType: 'knowledge_collection',
      entityId: id,
      actor: 'user',
      oldValue: { name: existing.name },
      newValue: { name: row.name },
    });

    return Response.json({ ok: true, collection: row });
  } catch (err) {
    if (isUniqueViolation(err)) {
      return apiError('NAME_CONFLICT', 'A collection with this name already exists', 409);
    }
    console.error('Collection rename failed:', err);
    return apiError('RENAME_FAILED', 'Failed to rename collection', 500);
  }
}

// ---------------------------------------------------------------------------
// DELETE /api/knowledge/collections/[id] — delete a collection (items cascade).
// ---------------------------------------------------------------------------
export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;

  const [existing] = await db
    .select()
    .from(knowledgeCollections)
    .where(eq(knowledgeCollections.id, id))
    .limit(1);
  if (!existing) return apiError('NOT_FOUND', 'Collection not found', 404);

  await db.delete(knowledgeCollections).where(eq(knowledgeCollections.id, id));

  await logAudit({
    eventType: 'knowledge_collection_deleted',
    entityType: 'knowledge_collection',
    entityId: id,
    actor: 'user',
    oldValue: { name: existing.name },
  });

  return Response.json({ ok: true });
}
