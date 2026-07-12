import { NextRequest } from 'next/server';
import { and, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '@/lib/db/connection';
import { knowledgeCollectionItems, knowledgeCollections } from '@/lib/db/schema';
import { apiError } from '@/lib/api/errors';
import { logAudit } from '@/lib/audit/log';
import { isForeignKeyViolation } from '@/lib/db/pg-errors';

const itemsSchema = z.object({
  library_process_ids: z.array(z.string().uuid()).min(1).max(500),
});

async function loadCollection(id: string) {
  const [row] = await db
    .select()
    .from(knowledgeCollections)
    .where(eq(knowledgeCollections.id, id))
    .limit(1);
  return row ?? null;
}

async function parseBody(req: NextRequest) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return { error: apiError('INVALID_BODY', 'Request body must be valid JSON', 400) };
  }
  const parsed = itemsSchema.safeParse(body);
  if (!parsed.success) {
    return {
      error: apiError('VALIDATION_ERROR', 'Invalid items payload', 400, {
        issues: parsed.error.issues,
      }),
    };
  }
  return { data: parsed.data };
}

// ---------------------------------------------------------------------------
// POST /api/knowledge/collections/[id]/items — bulk add library processes.
// Already-present processes are skipped (idempotent).
// ---------------------------------------------------------------------------
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const collection = await loadCollection(id);
  if (!collection) return apiError('NOT_FOUND', 'Collection not found', 404);

  const { data, error } = await parseBody(req);
  if (error) return error;

  let inserted: Array<{ id: string }>;
  try {
    inserted = await db
      .insert(knowledgeCollectionItems)
      .values(
        data!.library_process_ids.map((pid) => ({ collectionId: id, libraryProcessId: pid })),
      )
      .onConflictDoNothing()
      .returning({ id: knowledgeCollectionItems.id });
  } catch (err) {
    if (isForeignKeyViolation(err)) {
      return apiError('UNKNOWN_PROCESS', 'One or more library processes do not exist', 400);
    }
    throw err;
  }

  await logAudit({
    eventType: 'knowledge_collection_items_added',
    entityType: 'knowledge_collection',
    entityId: id,
    actor: 'user',
    metadata: {
      requested: data!.library_process_ids.length,
      added: inserted.length,
      libraryProcessIds: data!.library_process_ids,
    },
  });

  return Response.json({ ok: true, added: inserted.length });
}

// ---------------------------------------------------------------------------
// DELETE /api/knowledge/collections/[id]/items — bulk remove (same shape).
// ---------------------------------------------------------------------------
export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const collection = await loadCollection(id);
  if (!collection) return apiError('NOT_FOUND', 'Collection not found', 404);

  const { data, error } = await parseBody(req);
  if (error) return error;

  const removed = await db
    .delete(knowledgeCollectionItems)
    .where(
      and(
        eq(knowledgeCollectionItems.collectionId, id),
        inArray(knowledgeCollectionItems.libraryProcessId, data!.library_process_ids),
      ),
    )
    .returning({ id: knowledgeCollectionItems.id });

  await logAudit({
    eventType: 'knowledge_collection_items_removed',
    entityType: 'knowledge_collection',
    entityId: id,
    actor: 'user',
    metadata: {
      requested: data!.library_process_ids.length,
      removed: removed.length,
      libraryProcessIds: data!.library_process_ids,
    },
  });

  return Response.json({ ok: true, removed: removed.length });
}
