/**
 * Integration test for runHealthSnapshot — runs against the real
 * AutonomousBusiness database (cleanup pattern from monitoring-cadence.test.ts).
 * Asserts one snapshot row is inserted with every top-level metric key present
 * and numeric aggregates, then deletes the row and restores the cadence marker.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '@/lib/db/connection';
import { pipelineHealthSnapshots } from '@/lib/db/schema';
import { runHealthSnapshot, type HealthSnapshotMetrics } from '../health-snapshot';
import { getSetting, setSetting } from '../settings';

let snapshotId: string | null = null;
let priorMarker: string | null = null;

beforeAll(async () => {
  priorMarker = await getSetting<string | null>('last_health_snapshot_at', null);
});

afterAll(async () => {
  if (snapshotId) {
    await db
      .delete(pipelineHealthSnapshots)
      .where(eq(pipelineHealthSnapshots.id, snapshotId));
  }
  // Restore the cadence marker so this test doesn't skip the next real snapshot
  if (priorMarker !== null) {
    await setSetting('last_health_snapshot_at', priorMarker, 'test_cleanup');
  }
});

describe('runHealthSnapshot', () => {
  it('inserts one snapshot row covering the last 24h with all metric groups', async () => {
    const summary = await runHealthSnapshot();
    snapshotId = summary.snapshotId;

    expect(summary.snapshotId).toBeTruthy();
    const start = new Date(summary.periodStart).getTime();
    const end = new Date(summary.periodEnd).getTime();
    expect(end - start).toBe(24 * 3600_000);

    const [row] = await db
      .select()
      .from(pipelineHealthSnapshots)
      .where(eq(pipelineHealthSnapshots.id, summary.snapshotId));
    expect(row).toBeDefined();

    const metrics = row.metrics as HealthSnapshotMetrics;

    // Every top-level metric group is present
    expect(metrics.submissionsByStatus).toBeTypeOf('object');
    expect(metrics.submissionsLast24h).toBeTypeOf('number');
    expect(Array.isArray(metrics.stageFailureRates.workflowRuns7d)).toBe(true);
    expect(metrics.stageFailureRates.failedAuditEvents24h).toBeTypeOf('object');
    expect(metrics.gapStats.byType).toBeTypeOf('object');
    expect(metrics.gapStats.byStatus).toBeTypeOf('object');
    expect(metrics.libraryStats.processesByStatus).toBeTypeOf('object');
    expect(metrics.libraryStats.matchesByStatus).toBeTypeOf('object');
    expect(metrics.gateStats.created7d).toBeTypeOf('number');
    expect(metrics.gateStats.respondedByUser7d).toBeTypeOf('number');
    expect(metrics.gateStats.respondedByAutopilot7d).toBeTypeOf('number');
    expect(metrics.gateStats.expired7d).toBeTypeOf('number');
    expect(metrics.costs.last24hByStage).toBeTypeOf('object');
    expect(metrics.costs.last7dByStage).toBeTypeOf('object');
    expect(metrics.costs.totalLast24h).toBeTypeOf('number');
    expect(metrics.costs.totalLast7d).toBeTypeOf('number');
    expect(metrics.citations.verified).toBeTypeOf('number');
    expect(metrics.citations.failed).toBeTypeOf('number');
    expect(metrics.citations.unverified).toBeTypeOf('number');

    // Counts are real numbers, not NaN / strings
    for (const value of Object.values(metrics.submissionsByStatus)) {
      expect(Number.isFinite(value)).toBe(true);
    }
    expect(Number.isFinite(metrics.costs.totalLast7d)).toBe(true);

    // Nullable ratios are either null or finite in [0, ∞)
    for (const ratio of [
      metrics.gapStats.researchCoverage,
      metrics.libraryStats.matchAcceptanceRate,
      metrics.costs.errorRate24h,
      metrics.gateStats.medianResponseLatencySeconds,
    ]) {
      if (ratio !== null) expect(Number.isFinite(ratio)).toBe(true);
    }

    // Cadence marker advanced to the snapshot's period end
    const marker = await getSetting<string | null>('last_health_snapshot_at', null);
    expect(marker).toBe(summary.periodEnd);
  });
});
