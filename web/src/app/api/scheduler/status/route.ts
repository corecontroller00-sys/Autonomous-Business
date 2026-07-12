import { desc, eq, and, gt, sql } from 'drizzle-orm';
import { db } from '@/lib/db/connection';
import { schedulerRuns, approvalGates, monitoringSchedules } from '@/lib/db/schema';
import { isAutopilotPaused } from '@/lib/scheduler/settings';

export async function GET() {
  const [recentRuns, paused, [pendingGates], [dueSchedules]] = await Promise.all([
    db.select().from(schedulerRuns).orderBy(desc(schedulerRuns.startedAt)).limit(20),
    isAutopilotPaused(),
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(approvalGates)
      .where(and(eq(approvalGates.status, 'pending'), gt(approvalGates.expiresAt, new Date()))),
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(monitoringSchedules)
      .where(
        and(
          eq(monitoringSchedules.active, true),
          sql`${monitoringSchedules.nextRunAt} <= now()`,
        ),
      ),
  ]);

  const lastRun = recentRuns[0] ?? null;
  const staleMs = lastRun ? Date.now() - new Date(lastRun.startedAt).getTime() : null;

  return Response.json({
    paused,
    lastTickAt: lastRun?.startedAt ?? null,
    heartbeatStale: staleMs === null || staleMs > 15 * 60_000,
    pendingGates: pendingGates?.count ?? 0,
    dueMonitoringSchedules: dueSchedules?.count ?? 0,
    recentRuns,
  });
}
