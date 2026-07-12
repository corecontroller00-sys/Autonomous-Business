import { NextRequest } from 'next/server';
import { z } from 'zod';
import { db } from '@/lib/db/connection';
import { knowledgeCollections } from '@/lib/db/schema';
import { apiError } from '@/lib/api/errors';
import { logAudit } from '@/lib/audit/log';
import { isUniqueViolation } from '@/lib/db/pg-errors';

const createSchema = z.object({
  name: z.string().trim().min(1).max(120),
});

// ---------------------------------------------------------------------------
// POST /api/knowledge/collections — create a custom collection.
// ---------------------------------------------------------------------------
export async function POST(req: NextRequest) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return apiError('INVALID_BODY', 'Request body must be valid JSON', 400);
  }

  const parsed = createSchema.safeParse(body);
  if (!parsed.success) {
    return apiError('VALIDATION_ERROR', 'Invalid collection payload', 400, {
      issues: parsed.error.issues,
    });
  }

  try {
    const [row] = await db
      .insert(knowledgeCollections)
      .values({ name: parsed.data.name })
      .returning();

    await logAudit({
      eventType: 'knowledge_collection_created',
      entityType: 'knowledge_collection',
      entityId: row.id,
      actor: 'user',
      newValue: { name: row.name },
    });

    return Response.json({ ok: true, collection: row }, { status: 201 });
  } catch (err) {
    if (isUniqueViolation(err)) {
      return apiError('NAME_CONFLICT', 'A collection with this name already exists', 409);
    }
    console.error('Collection create failed:', err);
    return apiError('CREATE_FAILED', 'Failed to create collection', 500);
  }
}
