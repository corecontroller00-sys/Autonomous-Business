import { db } from '@/lib/db/connection';
import { submissions, rateLimits } from '@/lib/db/schema';
import { and, eq, gt, count, sql } from 'drizzle-orm';

export async function checkRateLimit(params: {
  source: string;
  submittedBy?: string;
}): Promise<{ allowed: boolean; limit?: number; windowSeconds?: number }> {
  const [limitConfig] = await db
    .select()
    .from(rateLimits)
    .where(and(eq(rateLimits.source, params.source), eq(rateLimits.active, true)))
    .limit(1);

  if (!limitConfig) return { allowed: true };

  const windowStart = sql`now() - (${limitConfig.windowSeconds} || ' seconds')::interval`;

  const whereClause =
    params.submittedBy
      ? and(
          eq(submissions.source, params.source),
          eq(submissions.submittedBy, params.submittedBy),
          gt(submissions.submittedAt, windowStart),
        )
      : and(
          eq(submissions.source, params.source),
          gt(submissions.submittedAt, windowStart),
        );

  const [result] = await db
    .select({ total: count() })
    .from(submissions)
    .where(whereClause);

  const total = result?.total ?? 0;
  return {
    allowed: total < limitConfig.maxSubmissions,
    limit: limitConfig.maxSubmissions,
    windowSeconds: limitConfig.windowSeconds,
  };
}
