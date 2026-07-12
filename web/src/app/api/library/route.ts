import { NextRequest } from 'next/server';
import { and, desc, eq, ilike, inArray, type SQL } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '@/lib/db/connection';
import { libraryProcesses, submissions, sourceDocuments } from '@/lib/db/schema';
import { apiError } from '@/lib/api/errors';
import { promoteProcess } from '@/lib/library/promote';

const LIBRARY_STATUSES = ['candidate', 'validated', 'proven', 'archived'] as const;

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const status = searchParams.get('status');
  const businessFunction = searchParams.get('function');
  const q = searchParams.get('q');

  const conditions: SQL[] = [];
  if (status) {
    if (!(LIBRARY_STATUSES as readonly string[]).includes(status)) {
      return apiError('INVALID_STATUS', `status must be one of: ${LIBRARY_STATUSES.join(', ')}`, 400);
    }
    conditions.push(eq(libraryProcesses.status, status as (typeof LIBRARY_STATUSES)[number]));
  }
  if (businessFunction) {
    conditions.push(eq(libraryProcesses.businessFunction, businessFunction));
  }
  if (q) {
    conditions.push(ilike(libraryProcesses.name, `%${q}%`));
  }

  const rows = await db
    .select({
      libraryProcess: libraryProcesses,
      sourceUrl: submissions.url,
    })
    .from(libraryProcesses)
    .leftJoin(submissions, eq(libraryProcesses.sourceSubmissionId, submissions.id))
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(desc(libraryProcesses.promotedAt));

  // Source titles live on source_documents (first doc per submission wins)
  const submissionIds = [...new Set(rows.map((r) => r.libraryProcess.sourceSubmissionId))];
  const titles = new Map<string, string | null>();
  if (submissionIds.length > 0) {
    const docs = await db
      .select({
        submissionId: sourceDocuments.submissionId,
        title: sourceDocuments.title,
      })
      .from(sourceDocuments)
      .where(inArray(sourceDocuments.submissionId, submissionIds));
    for (const doc of docs) {
      if (!titles.has(doc.submissionId)) titles.set(doc.submissionId, doc.title);
    }
  }

  return Response.json({
    data: rows.map((r) => ({
      ...r.libraryProcess,
      sourceUrl: r.sourceUrl,
      sourceTitle: titles.get(r.libraryProcess.sourceSubmissionId) ?? null,
    })),
    total: rows.length,
  });
}

const promoteBodySchema = z.object({
  process_id: z.string().uuid(),
  curator_notes: z.string().max(2000).optional(),
});

export async function POST(req: NextRequest) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return apiError('INVALID_BODY', 'Request body must be valid JSON', 400);
  }

  const parsed = promoteBodySchema.safeParse(body);
  if (!parsed.success) {
    return apiError('VALIDATION_ERROR', 'Invalid promote payload', 400, {
      issues: parsed.error.issues,
    });
  }

  try {
    const row = await promoteProcess({
      processId: parsed.data.process_id,
      promotedBy: 'human',
      curatorNotes: parsed.data.curator_notes,
    });
    return Response.json({ ok: true, libraryProcess: row }, { status: 201 });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (message.includes('not found')) {
      return apiError('NOT_FOUND', message, 404);
    }
    console.error('Library promotion failed:', err);
    return apiError('PROMOTION_FAILED', message, 500);
  }
}
