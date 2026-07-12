import { NextRequest } from 'next/server';
import { desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '@/lib/db/connection';
import { sourceDocuments, submissions } from '@/lib/db/schema';
import { apiError } from '@/lib/api/errors';
import { requireCallbackSecret } from '@/lib/api/callback-auth';

/**
 * Internal endpoint replacing INGEST's "Persist Source Document" Postgres node.
 * Called by the INGEST workflow after yt-dlp transcript extraction; the
 * returned source_document_id is passed onward to the extraction prompt build.
 */
const sourceDocumentPayloadSchema = z.object({
  video_id: z.string().optional(),
  title: z.string().optional(),
  channel_name: z.string().optional(),
  upload_date: z.string().optional(),
  duration_seconds: z.number().optional(),
  raw_content: z.string(),
  content_format: z.string().optional(),
  transcript_unavailable: z.boolean().optional(),
});

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const authFailure = requireCallbackSecret(req);
  if (authFailure) return authFailure;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return apiError('INVALID_BODY', 'Request body must be valid JSON', 400);
  }

  const parsed = sourceDocumentPayloadSchema.safeParse(body);
  if (!parsed.success) {
    return apiError('VALIDATION_ERROR', 'Invalid source document payload', 400, {
      issues: parsed.error.issues,
    });
  }

  const payload = parsed.data;

  const [submission] = await db
    .select({ id: submissions.id })
    .from(submissions)
    .where(eq(submissions.id, id))
    .limit(1);

  if (!submission) return apiError('NOT_FOUND', 'Submission not found', 404);

  // Same metadata shape the n8n Postgres node wrote (the INGEST callback
  // reads metadata.upload_date to derive the published date)
  const metadata = {
    upload_date: payload.upload_date ?? null,
    duration_seconds: payload.duration_seconds ?? null,
    transcript_available: !payload.transcript_unavailable,
  };

  const values = {
    videoId: payload.video_id ?? null,
    title: payload.title ?? null,
    channelName: payload.channel_name ?? null,
    rawContent: payload.raw_content,
    contentFormat: payload.content_format ?? 'srt',
    metadata,
  };

  // Dedupe: retries/reprocesses must update the submission's existing
  // source document instead of inserting a duplicate
  const [existing] = await db
    .select({ id: sourceDocuments.id })
    .from(sourceDocuments)
    .where(eq(sourceDocuments.submissionId, id))
    .orderBy(desc(sourceDocuments.createdAt))
    .limit(1);

  if (existing) {
    await db.update(sourceDocuments).set(values).where(eq(sourceDocuments.id, existing.id));
    return Response.json({ ok: true, source_document_id: existing.id });
  }

  const [created] = await db
    .insert(sourceDocuments)
    .values({
      submissionId: id,
      sourceType: 'youtube_video',
      ...values,
    })
    .returning({ id: sourceDocuments.id });

  return Response.json({ ok: true, source_document_id: created.id });
}
