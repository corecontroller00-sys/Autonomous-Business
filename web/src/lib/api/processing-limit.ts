import { db } from '@/lib/db/connection';
import { submissions, processingLimits } from '@/lib/db/schema';
import { and, eq, sql, asc } from 'drizzle-orm';
import { triggerIngestWorkflow } from '@/lib/n8n/trigger';

export async function checkProcessingLimit(stage: 'ingest'): Promise<{
  allowed: boolean;
  current: number;
  limit: number | null;
}> {
  const [config] = await db
    .select()
    .from(processingLimits)
    .where(and(eq(processingLimits.stage, stage), eq(processingLimits.active, true)))
    .limit(1);

  if (!config) return { allowed: true, current: 0, limit: null };

  const [{ count }] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(submissions)
    .where(eq(submissions.status, 'processing'));

  return {
    allowed: count < config.maxConcurrent,
    current: count,
    limit: config.maxConcurrent,
  };
}

/**
 * Attempt to claim a processing slot and trigger n8n for a queued submission.
 * Uses optimistic locking (WHERE status = 'queued') to prevent double-triggers.
 * Returns true if the submission was claimed and triggered.
 */
export async function claimAndTrigger(submission: {
  id: string;
  url: string;
  source: string;
  annotations: string | null;
}): Promise<boolean> {
  const [claimed] = await db
    .update(submissions)
    .set({ status: 'processing', processingStartedAt: new Date() })
    .where(and(eq(submissions.id, submission.id), eq(submissions.status, 'queued')))
    .returning();

  if (!claimed) return false;

  const triggered = await triggerIngestWorkflow({
    id: claimed.id,
    url: claimed.url,
    source: claimed.source,
    annotations: claimed.annotations ?? undefined,
  });

  if (!triggered) {
    // Revert — n8n didn't accept the work
    await db
      .update(submissions)
      .set({ status: 'queued', processingStartedAt: null })
      .where(eq(submissions.id, submission.id));
    return false;
  }

  return true;
}

/**
 * After a submission finishes processing, check for queued items and
 * trigger them if slots are available.
 */
export async function drainIngestQueue(): Promise<number> {
  const [config] = await db
    .select()
    .from(processingLimits)
    .where(and(eq(processingLimits.stage, 'ingest'), eq(processingLimits.active, true)))
    .limit(1);

  let slotsAvailable: number;

  if (!config) {
    // No limit configured — trigger all queued items (in case limit was just removed)
    slotsAvailable = 100;
  } else {
    const [{ count }] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(submissions)
      .where(eq(submissions.status, 'processing'));

    slotsAvailable = config.maxConcurrent - count;
    if (slotsAvailable <= 0) return 0;
  }

  const queued = await db
    .select()
    .from(submissions)
    .where(eq(submissions.status, 'queued'))
    .orderBy(asc(submissions.submittedAt))
    .limit(slotsAvailable);

  let triggered = 0;
  for (const sub of queued) {
    const ok = await claimAndTrigger(sub);
    if (ok) triggered++;
  }

  return triggered;
}
