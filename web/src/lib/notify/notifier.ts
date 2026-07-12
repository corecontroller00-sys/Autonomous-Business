// Thin notification layer (M8b). The only implementation today is the no-op
// DashboardNotifier — the dashboard/status pages ARE the notification surface,
// pulling the same digest via buildDigest().
//
// Future channels (email, Telegram) should be added either as a dedicated n8n
// workflow triggered from the scheduler tick, or as an SMTP-backed Notifier
// implementation here. Deliberately NOT used for this:
// web/src/lib/services/instantly.ts — that client drives cold-email marketing
// campaigns for playbook execution; transactional operator notifications must
// never go through a cold-email campaign tool.

import { and, desc, eq, gt, gte, like, inArray } from 'drizzle-orm';
import { db } from '@/lib/db/connection';
import { approvalGates, auditLog, pipelineHealthSnapshots } from '@/lib/db/schema';
import type { HealthSnapshotMetrics } from '@/lib/scheduler/health-snapshot';

export interface Digest {
  pendingGates: number;
  autopilotActions24h: number;
  failures24h: number;
  healthWarnings: string[];
}

export interface Notifier {
  send(digest: Digest): Promise<void>;
}

/**
 * No-op notifier: the dashboard surfaces the digest by polling, so "sending"
 * is a non-action. Swap in an SMTP/n8n-backed implementation for push channels.
 */
export class DashboardNotifier implements Notifier {
  async send(_digest: Digest): Promise<void> {
    // Intentionally empty — the dashboard pulls via buildDigest().
  }
}

/** Audit event types that represent autopilot acting on the pipeline. */
const AUTOPILOT_ACTION_EVENTS = [
  'autopilot_gate_approved',
  'autopilot_monitor_triggered',
  'autopilot_experiment_concluded',
  'monitoring_cap_reached',
];

/** Thresholds for healthWarnings derived from the latest snapshot. */
const ERROR_RATE_WARN = 0.1; // >10% failed API calls in 24h
const GATE_LATENCY_WARN_SECONDS = 24 * 3600; // median response > 24h

/**
 * Build the operator digest from live data. Reusable by the dashboard and
 * status endpoints as well as any future push Notifier.
 */
export async function buildDigest(): Promise<Digest> {
  const dayAgo = new Date(Date.now() - 86_400_000);

  const pendingGateRows = await db
    .select({ id: approvalGates.id })
    .from(approvalGates)
    .where(
      and(eq(approvalGates.status, 'pending'), gt(approvalGates.expiresAt, new Date())),
    );

  const autopilotRows = await db
    .select({ id: auditLog.id })
    .from(auditLog)
    .where(
      and(
        inArray(auditLog.eventType, AUTOPILOT_ACTION_EVENTS),
        gte(auditLog.createdAt, dayAgo),
      ),
    );

  const failureRows = await db
    .select({ id: auditLog.id })
    .from(auditLog)
    .where(
      and(like(auditLog.eventType, '%\\_failed'), gte(auditLog.createdAt, dayAgo)),
    );

  const healthWarnings: string[] = [];
  const [latestSnapshot] = await db
    .select({ metrics: pipelineHealthSnapshots.metrics })
    .from(pipelineHealthSnapshots)
    .orderBy(desc(pipelineHealthSnapshots.periodEnd))
    .limit(1);

  if (latestSnapshot) {
    const m = latestSnapshot.metrics as Partial<HealthSnapshotMetrics>;
    const errorRate = m.costs?.errorRate24h;
    if (errorRate != null && errorRate > ERROR_RATE_WARN) {
      healthWarnings.push(
        `API error rate ${(errorRate * 100).toFixed(1)}% in the last 24h`,
      );
    }
    const latency = m.gateStats?.medianResponseLatencySeconds;
    if (latency != null && latency > GATE_LATENCY_WARN_SECONDS) {
      healthWarnings.push(
        `Median gate response latency ${(latency / 3600).toFixed(1)}h exceeds 24h`,
      );
    }
    const expired = m.gateStats?.expired7d;
    if (expired != null && expired > 0) {
      healthWarnings.push(`${expired} approval gate(s) expired unanswered in the last 7d`);
    }
  }

  return {
    pendingGates: pendingGateRows.length,
    autopilotActions24h: autopilotRows.length,
    failures24h: failureRows.length,
    healthWarnings,
  };
}
