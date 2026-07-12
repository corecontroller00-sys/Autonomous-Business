// Daily pipeline health snapshot — one pipeline_health_snapshots row covering
// the last 24h, computed from cheap SQL aggregates. Runs even while autopilot
// is paused (observability must not go dark), gated by the
// 'last_health_snapshot_at' marker in tick.ts.

import { sql } from 'drizzle-orm';
import { db } from '@/lib/db/connection';
import { pipelineHealthSnapshots } from '@/lib/db/schema';
import { setSetting } from './settings';

export interface HealthSnapshotMetrics {
  submissionsByStatus: Record<string, number>;
  submissionsLast24h: number;
  stageFailureRates: {
    workflowRuns7d: { stage: string; status: string; count: number }[];
    failedAuditEvents24h: Record<string, number>;
  };
  gapStats: {
    byType: Record<string, number>;
    byStatus: Record<string, number>;
    /** dossiers created (7d) / gaps added (7d); null when no gaps were added. */
    researchCoverage: number | null;
  };
  libraryStats: {
    processesByStatus: Record<string, number>;
    matchesByStatus: Record<string, number>;
    /** (accepted+applied) / (accepted+applied+rejected); null when nothing decided. */
    matchAcceptanceRate: number | null;
  };
  gateStats: {
    created7d: number;
    respondedByUser7d: number;
    respondedByAutopilot7d: number;
    expired7d: number;
    medianResponseLatencySeconds: number | null;
  };
  costs: {
    last24hByStage: Record<string, number>;
    last7dByStage: Record<string, number>;
    totalLast24h: number;
    totalLast7d: number;
    /** Fraction of api_calls_log rows with success=false (24h); null when no calls. */
    errorRate24h: number | null;
  };
  citations: {
    verified: number;
    failed: number;
    unverified: number;
  };
}

export interface HealthSnapshotSummary {
  snapshotId: string;
  periodStart: string;
  periodEnd: string;
}

/** Fold [{key, count}] rows into a plain Record. */
function toRecord(
  rows: { key: string | null; count: number }[],
): Record<string, number> {
  const out: Record<string, number> = {};
  for (const row of rows) {
    out[row.key ?? 'unknown'] = Number(row.count ?? 0);
  }
  return out;
}

export async function runHealthSnapshot(): Promise<HealthSnapshotSummary> {
  const periodEnd = new Date();
  const periodStartDate = new Date(periodEnd.getTime() - 24 * 3600_000);
  // Raw-SQL params: postgres-js rejects Date objects in untyped sql`` params,
  // so bind ISO strings (Postgres casts them to timestamptz on comparison).
  const periodStart = periodStartDate.toISOString();
  const sevenDaysAgo = new Date(periodEnd.getTime() - 7 * 86_400_000).toISOString();

  // 1. Submissions
  const submissionsByStatus = await db.execute<{ key: string; count: number }>(
    sql`SELECT status::text AS key, COUNT(*)::int AS count FROM submissions GROUP BY status`,
  );
  const [subs24h] = await db.execute<{ count: number }>(
    sql`SELECT COUNT(*)::int AS count FROM submissions WHERE submitted_at >= ${periodStart}`,
  );

  // 2. Stage failure rates
  const workflowRuns7d = await db.execute<{
    stage: string;
    status: string;
    count: number;
  }>(
    sql`SELECT stage::text AS stage, status, COUNT(*)::int AS count
        FROM n8n_workflow_runs
        WHERE created_at >= ${sevenDaysAgo}
        GROUP BY stage, status`,
  );
  const failedAudit24h = await db.execute<{ key: string; count: number }>(
    sql`SELECT event_type AS key, COUNT(*)::int AS count
        FROM audit_log
        WHERE event_type LIKE '%\\_failed' AND created_at >= ${periodStart}
        GROUP BY event_type`,
  );

  // 3. Gap stats
  const gapsByType = await db.execute<{ key: string; count: number }>(
    sql`SELECT gap_type::text AS key, COUNT(*)::int AS count FROM gaps GROUP BY gap_type`,
  );
  const gapsByStatus = await db.execute<{ key: string; count: number }>(
    sql`SELECT status::text AS key, COUNT(*)::int AS count FROM gaps GROUP BY status`,
  );
  const [coverage] = await db.execute<{ dossiers: number; gaps: number }>(
    sql`SELECT
          (SELECT COUNT(*)::int FROM research_dossiers WHERE created_at >= ${sevenDaysAgo}) AS dossiers,
          (SELECT COUNT(*)::int FROM gaps WHERE added_at >= ${sevenDaysAgo}) AS gaps`,
  );
  const gapsAdded7d = Number(coverage?.gaps ?? 0);
  const researchCoverage =
    gapsAdded7d > 0 ? Number(coverage?.dossiers ?? 0) / gapsAdded7d : null;

  // 4. Library stats
  const libProcByStatus = await db.execute<{ key: string; count: number }>(
    sql`SELECT status::text AS key, COUNT(*)::int AS count FROM library_processes GROUP BY status`,
  );
  const matchesByStatus = await db.execute<{ key: string; count: number }>(
    sql`SELECT status::text AS key, COUNT(*)::int AS count FROM gap_library_matches GROUP BY status`,
  );
  const matchRec = toRecord(matchesByStatus);
  const decided =
    (matchRec.accepted ?? 0) + (matchRec.applied ?? 0) + (matchRec.rejected ?? 0);
  const matchAcceptanceRate =
    decided > 0 ? ((matchRec.accepted ?? 0) + (matchRec.applied ?? 0)) / decided : null;

  // 5. Gate stats (7d) — one pass with FILTER clauses
  const [gateRow] = await db.execute<{
    created: number;
    responded_user: number;
    responded_autopilot: number;
    expired: number;
    median_latency: number | null;
  }>(
    sql`SELECT
          COUNT(*) FILTER (WHERE created_at >= ${sevenDaysAgo})::int AS created,
          COUNT(*) FILTER (WHERE responded_at >= ${sevenDaysAgo} AND responded_by IS NOT NULL AND responded_by <> 'autopilot')::int AS responded_user,
          COUNT(*) FILTER (WHERE responded_at >= ${sevenDaysAgo} AND responded_by = 'autopilot')::int AS responded_autopilot,
          COUNT(*) FILTER (WHERE status = 'expired' AND expires_at >= ${sevenDaysAgo})::int AS expired,
          percentile_cont(0.5) WITHIN GROUP (ORDER BY EXTRACT(EPOCH FROM responded_at - created_at))
            FILTER (WHERE responded_at IS NOT NULL AND responded_at >= ${sevenDaysAgo}) AS median_latency
        FROM approval_gates`,
  );

  // 6. Costs (api_calls_log)
  const costRows = await db.execute<{
    stage: string;
    cost_24h: string | number | null;
    cost_7d: string | number | null;
  }>(
    sql`SELECT stage::text AS stage,
          COALESCE(SUM(estimated_cost_usd) FILTER (WHERE created_at >= ${periodStart}), 0) AS cost_24h,
          COALESCE(SUM(estimated_cost_usd), 0) AS cost_7d
        FROM api_calls_log
        WHERE created_at >= ${sevenDaysAgo}
        GROUP BY stage`,
  );
  const [errRow] = await db.execute<{ total: number; failed: number }>(
    sql`SELECT COUNT(*)::int AS total,
          COUNT(*) FILTER (WHERE success = false)::int AS failed
        FROM api_calls_log
        WHERE created_at >= ${periodStart}`,
  );
  const last24hByStage: Record<string, number> = {};
  const last7dByStage: Record<string, number> = {};
  for (const row of costRows) {
    last24hByStage[row.stage] = Number(row.cost_24h ?? 0);
    last7dByStage[row.stage] = Number(row.cost_7d ?? 0);
  }
  const totalCalls24h = Number(errRow?.total ?? 0);

  // 7. Citations
  const [citRow] = await db.execute<{
    verified: number;
    failed: number;
    unverified: number;
  }>(
    sql`SELECT
          COUNT(*) FILTER (WHERE citation_verified IS TRUE)::int AS verified,
          COUNT(*) FILTER (WHERE citation_verified IS FALSE)::int AS failed,
          COUNT(*) FILTER (WHERE citation_verified IS NULL)::int AS unverified
        FROM process_steps`,
  );

  const metrics: HealthSnapshotMetrics = {
    submissionsByStatus: toRecord(submissionsByStatus),
    submissionsLast24h: Number(subs24h?.count ?? 0),
    stageFailureRates: {
      workflowRuns7d: workflowRuns7d.map((r) => ({
        stage: r.stage,
        status: r.status,
        count: Number(r.count ?? 0),
      })),
      failedAuditEvents24h: toRecord(failedAudit24h),
    },
    gapStats: {
      byType: toRecord(gapsByType),
      byStatus: toRecord(gapsByStatus),
      researchCoverage,
    },
    libraryStats: {
      processesByStatus: toRecord(libProcByStatus),
      matchesByStatus: matchRec,
      matchAcceptanceRate,
    },
    gateStats: {
      created7d: Number(gateRow?.created ?? 0),
      respondedByUser7d: Number(gateRow?.responded_user ?? 0),
      respondedByAutopilot7d: Number(gateRow?.responded_autopilot ?? 0),
      expired7d: Number(gateRow?.expired ?? 0),
      medianResponseLatencySeconds:
        gateRow?.median_latency != null ? Number(gateRow.median_latency) : null,
    },
    costs: {
      last24hByStage,
      last7dByStage,
      totalLast24h: Object.values(last24hByStage).reduce((a, b) => a + b, 0),
      totalLast7d: Object.values(last7dByStage).reduce((a, b) => a + b, 0),
      errorRate24h:
        totalCalls24h > 0 ? Number(errRow?.failed ?? 0) / totalCalls24h : null,
    },
    citations: {
      verified: Number(citRow?.verified ?? 0),
      failed: Number(citRow?.failed ?? 0),
      unverified: Number(citRow?.unverified ?? 0),
    },
  };

  const [row] = await db
    .insert(pipelineHealthSnapshots)
    .values({ periodStart: periodStartDate, periodEnd, metrics })
    .returning({ id: pipelineHealthSnapshots.id });

  await setSetting('last_health_snapshot_at', periodEnd.toISOString(), 'scheduler');

  return {
    snapshotId: row.id,
    periodStart,
    periodEnd: periodEnd.toISOString(),
  };
}
