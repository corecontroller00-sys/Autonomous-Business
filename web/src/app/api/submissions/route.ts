import { NextRequest } from 'next/server';
import { eq, and, inArray, desc, sql } from 'drizzle-orm';
import { db } from '@/lib/db/connection';
import { submissions, ideaModels, sourceDocuments } from '@/lib/db/schema';
import { submissionInputSchema } from '@/lib/schemas/submission';
import { apiError } from '@/lib/api/errors';
import { isSupportedUrl, checkYouTubeReachability } from '@/lib/api/url-validation';
import { checkRateLimit } from '@/lib/api/rate-limit';
import { triggerIngestWorkflow } from '@/lib/n8n/trigger';

export async function POST(req: NextRequest) {
  // 1. Parse and validate body
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return apiError('INVALID_BODY', 'Request body must be valid JSON', 400);
  }

  const parsed = submissionInputSchema.safeParse(body);
  if (!parsed.success) {
    return apiError('VALIDATION_ERROR', 'Invalid request body', 400, {
      issues: parsed.error.issues,
    });
  }

  const { url, source, annotations } = parsed.data;

  // 2. URL format — only YouTube supported for now
  if (!isSupportedUrl(url)) {
    return apiError(
      'INVALID_URL',
      'Only YouTube URLs (youtube.com, youtu.be) are currently supported',
      422,
    );
  }

  // 3. Duplicate check — active submissions with the same URL
  const [existing] = await db
    .select({ id: submissions.id, status: submissions.status })
    .from(submissions)
    .where(
      and(
        eq(submissions.url, url),
        // Active = not in terminal states that allow re-submission
        inArray(submissions.status, [
          'pending_validation',
          'queued',
          'processing',
          'ingested',
          'pending_review',
          'approved',
        ]),
      ),
    )
    .limit(1);

  if (existing) {
    return apiError('DUPLICATE_URL', 'An active submission already exists for this URL', 409, {
      existingSubmissionId: existing.id,
      existingStatus: existing.status,
    });
  }

  // 4. Source reachability — YouTube oEmbed check
  const reachability = await checkYouTubeReachability(url);
  if (!reachability.reachable) {
    return apiError(
      'SOURCE_UNAVAILABLE',
      'The YouTube video could not be reached. It may be private, deleted, or unavailable.',
      422,
    );
  }

  // 5. Rate limit check
  const submittedBy = req.headers.get('x-user-id') ?? undefined;
  const rateCheck = await checkRateLimit({ source, submittedBy });
  if (!rateCheck.allowed) {
    return apiError(
      'RATE_LIMITED',
      `Submission limit reached. Max ${rateCheck.limit} submissions per ${Math.floor((rateCheck.windowSeconds ?? 3600) / 60)} minutes.`,
      429,
      { limit: rateCheck.limit, windowSeconds: rateCheck.windowSeconds },
    );
  }

  // 6. Insert submission
  const [submission] = await db
    .insert(submissions)
    .values({
      url,
      source,
      submittedBy,
      annotations,
      status: 'queued',
    })
    .returning();

  // 7. Trigger n8n workflow (non-fatal on failure)
  await triggerIngestWorkflow({
    id: submission.id,
    url: submission.url,
    source: submission.source,
    annotations: submission.annotations ?? undefined,
  });

  return Response.json({ id: submission.id, status: submission.status }, { status: 201 });
}

export async function GET(req: NextRequest) {
  const { searchParams } = req.nextUrl;
  const status = searchParams.get('status');
  const limit = Math.min(parseInt(searchParams.get('limit') ?? '50', 10), 200);
  const offset = parseInt(searchParams.get('offset') ?? '0', 10);

  const where = status
    ? eq(submissions.status, status as (typeof submissions.status.enumValues)[number])
    : undefined;

  const ideaCountSq = db
    .select({
      submissionId: ideaModels.submissionId,
      count: sql<number>`count(*)::int`.as('count'),
      furthestStage: sql<string>`max(pipeline_stage)`.as('furthest_stage'),
      gapTotal: sql<number>`sum(case when analyze_status = 'completed' then 1 else 0 end)::int`.as('gap_total'),
    })
    .from(ideaModels)
    .groupBy(ideaModels.submissionId)
    .as('idea_counts');

  const titleSq = db
    .selectDistinctOn([sourceDocuments.submissionId], {
      submissionId: sourceDocuments.submissionId,
      title: sourceDocuments.title,
    })
    .from(sourceDocuments)
    .as('titles');

  const rows = await db
    .select({
      id: submissions.id,
      url: submissions.url,
      source: submissions.source,
      status: submissions.status,
      submittedAt: submissions.submittedAt,
      retryCount: submissions.retryCount,
      idea_count: sql<number>`coalesce(${ideaCountSq.count}, 0)`,
      furthest_stage: ideaCountSq.furthestStage,
      analyzed_count: sql<number>`coalesce(${ideaCountSq.gapTotal}, 0)`,
      title: titleSq.title,
    })
    .from(submissions)
    .leftJoin(ideaCountSq, eq(submissions.id, ideaCountSq.submissionId))
    .leftJoin(titleSq, eq(submissions.id, titleSq.submissionId))
    .where(where)
    .orderBy(desc(submissions.submittedAt))
    .limit(limit)
    .offset(offset);

  const [{ total }] = await db
    .select({ total: sql<number>`count(*)::int` })
    .from(submissions)
    .where(where);

  return Response.json({ data: rows, pagination: { total, limit, offset } });
}
