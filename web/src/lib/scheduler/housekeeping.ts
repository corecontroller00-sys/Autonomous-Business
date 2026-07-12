import { and, eq, lt, inArray, isNotNull } from 'drizzle-orm';
import { db } from '@/lib/db/connection';
import {
  submissions,
  processes,
  n8nWorkflowRuns,
  executionLogs,
  auditLog,
} from '@/lib/db/schema';
import { logAudit } from '@/lib/audit/log';
import { expireStaleGates } from '@/lib/orchestrator/gate-expiration';
import { drainIngestQueue } from '@/lib/api/processing-limit';
import { getPhaseConfig } from '@/lib/n8n/phase-config';

export interface HousekeepingSummary {
  expiredGates: number;
  stuckSubmissionsRequeued: number;
  stuckSubmissionsFailed: number;
  stuckAnalyzesReset: number;
  stuckWorkflowRunsFailed: number;
  stuckExecutionLogsFailed: number;
  queueDrained: number;
  auditRowsPruned: number;
}

const MAX_STUCK_RETRIES = 3;

/**
 * Statuses that indicate an n8n workflow is (supposedly) actively working on
 * the submission, mapped to the phase whose timeout bounds them.
 */
const IN_FLIGHT_STATUS_PHASE = {
  processing: 'ingest',
} as const;

/** Max age for an n8n_workflow_runs row stuck in 'running' (hours). */
const STUCK_RUN_MAX_AGE_HOURS = 2;
/** Max age for an execution log stuck in 'running' (EXECUTE is simulated). */
const STUCK_EXECUTION_MAX_AGE_HOURS = 2;
/** Retention window for high-volume audit rows (days). */
const AUDIT_RETENTION_DAYS = 90;
/** Only these high-volume event types are pruned; decisions/gates are kept forever. */
const PRUNABLE_AUDIT_EVENTS = ['state_transition', 'batch_cleanup'];

/**
 * One pass of pipeline housekeeping. Runs on every scheduler tick, even when
 * autopilot is paused (expiring gates and recovering stuck jobs is safe).
 */
export async function runHousekeeping(): Promise<HousekeepingSummary> {
  const summary: HousekeepingSummary = {
    expiredGates: 0,
    stuckSubmissionsRequeued: 0,
    stuckSubmissionsFailed: 0,
    stuckAnalyzesReset: 0,
    stuckWorkflowRunsFailed: 0,
    stuckExecutionLogsFailed: 0,
    queueDrained: 0,
    auditRowsPruned: 0,
  };

  // 1. Expire stale approval gates (finally wiring the orphaned function)
  summary.expiredGates = await expireStaleGates();

  // 2. Stuck submissions: 'processing' beyond the phase timeout + grace.
  //    Under the retry cap they go back to 'queued' (drainIngestQueue below
  //    re-claims them); at the cap they fail with a real reason.
  for (const [status, phase] of Object.entries(IN_FLIGHT_STATUS_PHASE)) {
    const cfg = getPhaseConfig(phase as 'ingest');
    const cutoff = new Date(Date.now() - cfg.stuckAfterMinutes * 60_000);
    const stuck = await db
      .select({ id: submissions.id, retryCount: submissions.retryCount })
      .from(submissions)
      .where(
        and(
          eq(submissions.status, status as 'processing'),
          lt(submissions.processingStartedAt, cutoff),
        ),
      );

    for (const row of stuck) {
      const retry = row.retryCount < MAX_STUCK_RETRIES;
      await db
        .update(submissions)
        .set(
          retry
            ? {
                status: 'queued',
                processingStartedAt: null,
                retryCount: row.retryCount + 1,
                statusReason: `watchdog: requeued after stuck ${status} (retry ${row.retryCount + 1}/${MAX_STUCK_RETRIES})`,
              }
            : {
                status: 'failed',
                statusReason: `watchdog: stuck in ${status} — MAX_RETRIES_EXCEEDED (${MAX_STUCK_RETRIES})`,
              },
        )
        .where(eq(submissions.id, row.id));

      await logAudit({
        eventType: 'stuck_job_detected',
        entityType: 'submission',
        entityId: row.id,
        stage: phase as 'ingest',
        actor: 'watchdog',
        newValue: retry
          ? { status: 'queued', retryCount: row.retryCount + 1 }
          : { status: 'failed', reason: 'MAX_RETRIES_EXCEEDED' },
      });

      if (retry) summary.stuckSubmissionsRequeued++;
      else summary.stuckSubmissionsFailed++;
    }
  }

  // 2.5 Processes stuck mid-ANALYZE: the runner completed but its callback
  //     was lost (app down, 500, etc.) — analyzeStatus stays queued/processing
  //     forever with no submission-level signal. Reset to 'pending' past the
  //     analyze timeout so it can be re-triggered (UI button or auto-retry).
  {
    const cfg = getPhaseConfig('analyze');
    const cutoff = new Date(Date.now() - cfg.stuckAfterMinutes * 60_000);
    const stuckAnalyzes = await db
      .update(processes)
      .set({
        analyzeStatus: 'pending',
        analyzeStatusReason: 'watchdog: analyze callback never arrived — reset for retry',
      })
      .where(
        and(
          inArray(processes.analyzeStatus, ['queued', 'processing']),
          isNotNull(processes.analyzeStartedAt),
          lt(processes.analyzeStartedAt, cutoff),
        ),
      )
      .returning({ id: processes.id });

    for (const row of stuckAnalyzes) {
      await logAudit({
        eventType: 'stuck_job_detected',
        entityType: 'process',
        entityId: row.id,
        stage: 'analyze',
        actor: 'watchdog',
        newValue: { analyzeStatus: 'pending', reason: 'analyze callback lost' },
      });
    }
    summary.stuckAnalyzesReset = stuckAnalyzes.length;
  }

  // 3. n8n workflow runs stuck in 'running'
  const runCutoff = new Date(Date.now() - STUCK_RUN_MAX_AGE_HOURS * 3600_000);
  const stuckRuns = await db
    .update(n8nWorkflowRuns)
    .set({ status: 'failed', errorMessage: 'watchdog: run exceeded max age' })
    .where(
      and(
        eq(n8nWorkflowRuns.status, 'running'),
        lt(n8nWorkflowRuns.startedAt, runCutoff),
      ),
    )
    .returning({ id: n8nWorkflowRuns.id });
  summary.stuckWorkflowRunsFailed = stuckRuns.length;

  // 4. Execution logs stuck in 'running' (simulated EXECUTE should finish in minutes)
  const execCutoff = new Date(Date.now() - STUCK_EXECUTION_MAX_AGE_HOURS * 3600_000);
  const stuckExecs = await db
    .update(executionLogs)
    .set({ status: 'failed' })
    .where(
      and(eq(executionLogs.status, 'running'), lt(executionLogs.startedAt, execCutoff)),
    )
    .returning({ id: executionLogs.id });
  for (const row of stuckExecs) {
    await logAudit({
      eventType: 'stuck_job_detected',
      entityType: 'execution_log',
      entityId: row.id,
      stage: 'execute',
      actor: 'watchdog',
      newValue: { status: 'failed', reason: 'execution exceeded max age' },
    });
  }
  summary.stuckExecutionLogsFailed = stuckExecs.length;

  // 5. Refill ingest slots freed by the sweeps above
  summary.queueDrained = await drainIngestQueue();

  // 6. Audit retention: prune high-volume event types older than the window
  const auditCutoff = new Date(Date.now() - AUDIT_RETENTION_DAYS * 86_400_000);
  const pruned = await db
    .delete(auditLog)
    .where(
      and(
        inArray(auditLog.eventType, PRUNABLE_AUDIT_EVENTS),
        lt(auditLog.createdAt, auditCutoff),
      ),
    )
    .returning({ id: auditLog.id });
  summary.auditRowsPruned = pruned.length;

  return summary;
}
