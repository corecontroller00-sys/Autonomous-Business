import { NextRequest } from 'next/server';
import { eq, and, inArray, desc, asc, sql } from 'drizzle-orm';
import { db } from '@/lib/db/connection';
import { submissions, processes, sourceDocuments } from '@/lib/db/schema';
import { submissionInputSchema } from '@/lib/schemas/submission';
import { apiError } from '@/lib/api/errors';
import { isSupportedUrl, checkYouTubeReachability } from '@/lib/api/url-validation';
import { checkRateLimit } from '@/lib/api/rate-limit';
import { checkProcessingLimit, claimAndTrigger } from '@/lib/api/processing-limit';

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

  // 7. Check processing concurrency limit, then trigger n8n if a slot is available
  let responseStatus = submission.status;
  const limitCheck = await checkProcessingLimit('ingest');
  if (limitCheck.allowed) {
    const triggered = await claimAndTrigger(submission);
    if (triggered) responseStatus = 'processing';
  }

  return Response.json({ id: submission.id, status: responseStatus }, { status: 201 });
}

export async function GET(req: NextRequest) {
  const { searchParams } = req.nextUrl;
  const status = searchParams.get('status');
  const sortBy = searchParams.get('sort');
  const sortDir = searchParams.get('dir') === 'asc' ? 'asc' : 'desc';
  const limit = Math.min(parseInt(searchParams.get('limit') ?? '50', 10), 200);
  const offset = parseInt(searchParams.get('offset') ?? '0', 10);

  // Hide superseded failures: a failed/unprocessable/rejected attempt is
  // noise once ANY other attempt of the same URL got past ingestion. The row
  // stays in the DB (audit history) — it just doesn't clutter the list.
  const notSuperseded = sql`NOT (
    ${submissions.status} IN ('failed', 'unprocessable', 'rejected')
    AND EXISTS (
      SELECT 1 FROM submissions s2
      WHERE s2.url = ${submissions.url}
        AND s2.id != ${submissions.id}
        AND s2.status NOT IN ('failed', 'unprocessable', 'rejected')
    )
  )`;

  const where = status
    ? and(
        eq(submissions.status, status as (typeof submissions.status.enumValues)[number]),
        notSuperseded,
      )
    : notSuperseded;

  // Process counts and avg depth per submission
  const processCountSq = db
    .select({
      submissionId: processes.submissionId,
      count: sql<number>`count(*)::int`.as('count'),
      avgDepth: sql<number>`avg(depth_score::numeric)::numeric(3,2)`.as('avg_depth'),
    })
    .from(processes)
    .groupBy(processes.submissionId)
    .as('process_counts');

  const titleSq = db
    .selectDistinctOn([sourceDocuments.submissionId], {
      submissionId: sourceDocuments.submissionId,
      title: sourceDocuments.title,
      channelName: sourceDocuments.channelName,
    })
    .from(sourceDocuments)
    .as('titles');

  const avgDepthCol = sql<number | null>`${processCountSq.avgDepth}`;

  // Determine sort order (NULLS LAST so unprocessed submissions go to bottom)
  const orderByCol = sortBy === 'depth'
    ? sql`${avgDepthCol} ${sortDir === 'asc' ? sql`ASC` : sql`DESC`} NULLS LAST`
    : desc(submissions.submittedAt);

  const rows = await db
    .select({
      id: submissions.id,
      url: submissions.url,
      source: submissions.source,
      status: submissions.status,
      submittedAt: submissions.submittedAt,
      retryCount: submissions.retryCount,
      process_count: sql<number>`coalesce(${processCountSq.count}, 0)`,
      avg_depth_score: avgDepthCol,
      title: titleSq.title,
      channelName: titleSq.channelName,
      // Orchestrator's last recorded pipeline state. The transient submission
      // status flips to 'processing' whenever ANY phase re-runs; this field
      // remembers how far the submission actually got (dashboard stepper).
      pipeline_state: sql<string | null>`(
        SELECT ii.state FROM idea_iterations ii
        WHERE ii.submission_id = ${submissions.id}
        ORDER BY ii.entered_at DESC LIMIT 1
      )`,
    })
    .from(submissions)
    .leftJoin(processCountSq, eq(submissions.id, processCountSq.submissionId))
    .leftJoin(titleSq, eq(submissions.id, titleSq.submissionId))
    .where(where)
    .orderBy(orderByCol)
    .limit(limit)
    .offset(offset);

  const [{ total }] = await db
    .select({ total: sql<number>`count(*)::int` })
    .from(submissions)
    .where(where);

  return Response.json({ data: rows, pagination: { total, limit, offset } });
}
