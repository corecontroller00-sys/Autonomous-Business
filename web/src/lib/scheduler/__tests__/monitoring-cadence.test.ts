/**
 * Integration tests for runMonitoringCadence — due-selection, advancement,
 * and the observation-cap → threshold_extension path.
 *
 * Runs against the real AutonomousBusiness database (cleanup pattern from
 * src/lib/db/__tests__/integration.test.ts). N8N_WEBHOOK_BASE_URL is stubbed
 * to a dead port (vi.stubEnv precedent from gate-response.test.ts), so the
 * monitor trigger fails silently and no workflow actually fires.
 */

import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { eq, and, inArray } from 'drizzle-orm';
import { db } from '@/lib/db/connection';
import {
  submissions,
  executionPlaybooks,
  executionLogs,
  monitoringSchedules,
  approvalGates,
  auditLog,
} from '@/lib/db/schema';
import { runMonitoringCadence } from '../monitoring-cadence';

const TEST_URL = `https://www.youtube.com/watch?v=moncad-${Date.now()}`;

let submissionId: string;
let playbookId: string;
let dueLogId: string;
let capLogId: string;
let dueScheduleId: string;
let capScheduleId: string;

beforeAll(async () => {
  vi.stubEnv('N8N_WEBHOOK_BASE_URL', 'http://127.0.0.1:59999');

  const [sub] = await db
    .insert(submissions)
    .values({ url: TEST_URL, source: 'human', status: 'monitoring' })
    .returning();
  submissionId = sub.id;

  const [pb] = await db
    .insert(executionPlaybooks)
    .values({ submissionId, status: 'approved', budgetCapUsd: '500' })
    .returning();
  playbookId = pb.id;

  const [dueLog] = await db
    .insert(executionLogs)
    .values({ playbookId, iterationNumber: 1, status: 'completed' })
    .returning();
  dueLogId = dueLog.id;

  const [capLog] = await db
    .insert(executionLogs)
    .values({ playbookId, iterationNumber: 1, status: 'completed' })
    .returning();
  capLogId = capLog.id;

  // Schedule 1: due in the past, under the cap (processed first — earlier nextRunAt)
  const [dueSchedule] = await db
    .insert(monitoringSchedules)
    .values({
      submissionId,
      executionLogId: dueLogId,
      intervalHours: 24,
      nextRunAt: new Date(Date.now() - 2 * 3600_000),
      observationCount: 1,
      maxObservations: 10,
      diagnosePolicy: 'on_decline_or_final',
    })
    .returning();
  dueScheduleId = dueSchedule.id;

  // Schedule 2: due, but already at its observation cap
  const [capSchedule] = await db
    .insert(monitoringSchedules)
    .values({
      submissionId,
      executionLogId: capLogId,
      intervalHours: 24,
      nextRunAt: new Date(Date.now() - 1 * 3600_000),
      observationCount: 10,
      maxObservations: 10,
      diagnosePolicy: 'on_decline_or_final',
    })
    .returning();
  capScheduleId = capSchedule.id;
});

afterAll(async () => {
  vi.unstubAllEnvs();

  const gateRows = await db
    .select({ id: approvalGates.id })
    .from(approvalGates)
    .where(eq(approvalGates.submissionId, submissionId));
  const auditEntityIds = [
    submissionId,
    dueScheduleId,
    capScheduleId,
    ...gateRows.map((g) => g.id),
  ].filter(Boolean);

  if (auditEntityIds.length > 0) {
    await db.delete(auditLog).where(inArray(auditLog.entityId, auditEntityIds));
  }
  await db.delete(approvalGates).where(eq(approvalGates.submissionId, submissionId));
  await db
    .delete(monitoringSchedules)
    .where(eq(monitoringSchedules.submissionId, submissionId));
  await db.delete(executionLogs).where(eq(executionLogs.playbookId, playbookId));
  await db.delete(executionPlaybooks).where(eq(executionPlaybooks.id, playbookId));
  await db.delete(submissions).where(eq(submissions.id, submissionId));
});

describe('runMonitoringCadence', () => {
  it('processes due schedules: advances the healthy one, gates the capped one', async () => {
    const summary = await runMonitoringCadence();

    // The run may include unrelated due schedules from the shared dev DB,
    // so assert on our seeded rows rather than exact summary totals.
    expect(summary.due).toBeGreaterThanOrEqual(2);

    // Healthy schedule: nextRunAt advanced into the future, count incremented
    const [dueRow] = await db
      .select()
      .from(monitoringSchedules)
      .where(eq(monitoringSchedules.id, dueScheduleId));
    expect(dueRow.observationCount).toBe(2);
    expect(dueRow.active).toBe(true);
    expect(new Date(dueRow.nextRunAt).getTime()).toBeGreaterThan(Date.now());

    // Audit row for the trigger
    const [triggerAudit] = await db
      .select()
      .from(auditLog)
      .where(
        and(
          eq(auditLog.eventType, 'autopilot_monitor_triggered'),
          eq(auditLog.entityId, dueScheduleId),
        ),
      );
    expect(triggerAudit).toBeDefined();
    expect(triggerAudit.actor).toBe('autopilot');
    expect((triggerAudit.metadata as Record<string, unknown>).submissionId).toBe(
      submissionId,
    );

    // Capped schedule: deactivated, threshold_extension gate created
    const [capRow] = await db
      .select()
      .from(monitoringSchedules)
      .where(eq(monitoringSchedules.id, capScheduleId));
    expect(capRow.active).toBe(false);
    expect(capRow.observationCount).toBe(10); // not incremented

    const [gate] = await db
      .select()
      .from(approvalGates)
      .where(
        and(
          eq(approvalGates.submissionId, submissionId),
          eq(approvalGates.gateType, 'threshold_extension'),
        ),
      );
    expect(gate).toBeDefined();
    expect(gate.status).toBe('pending');
    const gatePayload = gate.payload as Record<string, unknown>;
    expect(gatePayload.what).toBe('Monitoring observation cap reached');
    expect(gatePayload.executionLogId).toBe(capLogId);

    const [capAudit] = await db
      .select()
      .from(auditLog)
      .where(
        and(
          eq(auditLog.eventType, 'monitoring_cap_reached'),
          eq(auditLog.entityId, capScheduleId),
        ),
      );
    expect(capAudit).toBeDefined();
  });

  it('skips schedules once a pending gate exists for the submission', async () => {
    // The threshold_extension gate from the previous test is still pending.
    // Make the healthy schedule due again and re-run.
    await db
      .update(monitoringSchedules)
      .set({ nextRunAt: new Date(Date.now() - 3600_000) })
      .where(eq(monitoringSchedules.id, dueScheduleId));

    await runMonitoringCadence();

    const [dueRow] = await db
      .select()
      .from(monitoringSchedules)
      .where(eq(monitoringSchedules.id, dueScheduleId));
    // Not advanced: pending-gate guard skipped it
    expect(dueRow.observationCount).toBe(2);
    expect(new Date(dueRow.nextRunAt).getTime()).toBeLessThan(Date.now());
  });

  it('skips schedules when the submission is no longer observable', async () => {
    // Resolve the pending gate, then park the submission in a terminal state
    await db
      .update(approvalGates)
      .set({ status: 'rejected' })
      .where(eq(approvalGates.submissionId, submissionId));
    await db
      .update(submissions)
      .set({ status: 'abandoned' })
      .where(eq(submissions.id, submissionId));

    await runMonitoringCadence();

    const [dueRow] = await db
      .select()
      .from(monitoringSchedules)
      .where(eq(monitoringSchedules.id, dueScheduleId));
    expect(dueRow.observationCount).toBe(2); // still untouched
  });
});
