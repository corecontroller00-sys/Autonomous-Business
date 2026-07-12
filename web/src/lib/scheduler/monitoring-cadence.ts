// Monitoring cadence — re-triggers the MONITOR workflow for active
// monitoring_schedules that are due. Created when a revision is approved
// (gate-response.ts); consumed here on every scheduler tick.

import { and, eq, lte, gt, sql } from 'drizzle-orm';
import { db } from '@/lib/db/connection';
import {
  monitoringSchedules,
  submissions,
  approvalGates,
  executionLogs,
} from '@/lib/db/schema';
import { logAudit } from '@/lib/audit/log';
import { createApprovalGate } from '@/lib/orchestrator/transitions';
import { triggerMonitorWorkflow } from '@/lib/n8n/trigger-monitor';

export interface MonitoringCadenceSummary {
  due: number;
  triggered: number;
  capReached: number;
  skipped: Record<string, number>;
}

/** Submission statuses under which a scheduled re-observation makes sense. */
const OBSERVABLE_STATUSES = new Set(['executing', 'monitoring']);

export async function runMonitoringCadence(): Promise<MonitoringCadenceSummary> {
  const summary: MonitoringCadenceSummary = {
    due: 0,
    triggered: 0,
    capReached: 0,
    skipped: {},
  };

  const skip = (reason: string) => {
    summary.skipped[reason] = (summary.skipped[reason] ?? 0) + 1;
  };

  const dueSchedules = await db
    .select()
    .from(monitoringSchedules)
    .where(
      and(
        eq(monitoringSchedules.active, true),
        lte(monitoringSchedules.nextRunAt, new Date()),
      ),
    )
    .orderBy(monitoringSchedules.nextRunAt);

  summary.due = dueSchedules.length;

  for (const schedule of dueSchedules) {
    try {
      // Guard 1: submission must still be in an observable state
      const [submission] = await db
        .select({ status: submissions.status })
        .from(submissions)
        .where(eq(submissions.id, schedule.submissionId))
        .limit(1);

      if (!submission || !OBSERVABLE_STATUSES.has(submission.status ?? '')) {
        skip('submission_not_observable');
        continue;
      }

      // Guard 2: no pending (unexpired) approval gate for the submission
      const [pendingGate] = await db
        .select({ id: approvalGates.id })
        .from(approvalGates)
        .where(
          and(
            eq(approvalGates.submissionId, schedule.submissionId),
            eq(approvalGates.status, 'pending'),
            gt(approvalGates.expiresAt, new Date()),
          ),
        )
        .limit(1);

      if (pendingGate) {
        skip('pending_gate');
        continue;
      }

      // Guard 3: observation cap — deactivate + ask a human to extend
      if (schedule.observationCount >= schedule.maxObservations) {
        await db
          .update(monitoringSchedules)
          .set({ active: false })
          .where(eq(monitoringSchedules.id, schedule.id));

        const gateId = await createApprovalGate(
          schedule.submissionId,
          'threshold_extension',
          {
            what: 'Monitoring observation cap reached',
            why: `Execution log observed ${schedule.observationCount}/${schedule.maxObservations} times without a decisive result`,
            executionLogId: schedule.executionLogId,
            monitoringScheduleId: schedule.id,
            observationCount: schedule.observationCount,
            maxObservations: schedule.maxObservations,
          },
        );

        await logAudit({
          eventType: 'monitoring_cap_reached',
          entityType: 'monitoring_schedule',
          entityId: schedule.id,
          stage: 'monitor',
          actor: 'autopilot',
          newValue: { active: false, gateId },
          metadata: {
            submissionId: schedule.submissionId,
            executionLogId: schedule.executionLogId,
            observationCount: schedule.observationCount,
            maxObservations: schedule.maxObservations,
          },
        });

        summary.capReached++;
        continue;
      }

      // Resolve the playbook for the trigger payload
      const [execLog] = await db
        .select({ playbookId: executionLogs.playbookId })
        .from(executionLogs)
        .where(eq(executionLogs.id, schedule.executionLogId))
        .limit(1);

      if (!execLog) {
        skip('execution_log_missing');
        continue;
      }

      const fired = await triggerMonitorWorkflow({
        executionLogId: schedule.executionLogId,
        playbookId: execLog.playbookId,
        submissionId: schedule.submissionId,
      });

      // Advance the schedule regardless of trigger success so a dead n8n
      // doesn't cause a hammering loop; the next interval retries naturally.
      await db
        .update(monitoringSchedules)
        .set({
          nextRunAt: new Date(Date.now() + schedule.intervalHours * 3600_000),
          observationCount: sql`${monitoringSchedules.observationCount} + 1`,
        })
        .where(eq(monitoringSchedules.id, schedule.id));

      await logAudit({
        eventType: 'autopilot_monitor_triggered',
        entityType: 'monitoring_schedule',
        entityId: schedule.id,
        stage: 'monitor',
        actor: 'autopilot',
        newValue: {
          observationCount: schedule.observationCount + 1,
          triggerDelivered: fired,
        },
        metadata: {
          submissionId: schedule.submissionId,
          executionLogId: schedule.executionLogId,
          intervalHours: schedule.intervalHours,
        },
      });

      summary.triggered++;
    } catch (err) {
      skip('error');
      console.error(`monitoring-cadence: schedule ${schedule.id} failed:`, err);
    }
  }

  return summary;
}
