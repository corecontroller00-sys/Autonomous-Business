import { eq, sql } from 'drizzle-orm';
import { db } from '@/lib/db/connection';
import { schedulerRuns } from '@/lib/db/schema';
import { runHousekeeping } from './housekeeping';
import { runMonitoringCadence } from './monitoring-cadence';
import { runAutopilot } from './autopilot';
import { runExperiments } from './experiments';
import { runHealthSnapshot } from './health-snapshot';
import { runRetrospective } from './retrospective';
import { isAutopilotPaused, getSetting, setSetting } from './settings';

export interface TickSummary {
  runId: string | null;
  skipped?: string;
  paused?: boolean;
  tasksRun: Record<string, unknown>;
  errors: Record<string, string>;
}

type TickTask = {
  name: string;
  /** Runs even when the kill switch is on (safe housekeeping). */
  runWhenPaused: boolean;
  /** Return false to skip this tick (cadence not due). */
  due?: () => Promise<boolean>;
  run: () => Promise<unknown>;
};

/** Marker-based daily/weekly cadence check using system_settings. */
async function dueEvery(markerKey: string, intervalMs: number): Promise<boolean> {
  const last = await getSetting<string | null>(markerKey, null);
  if (last && Date.now() - new Date(last).getTime() < intervalMs) return false;
  return true;
}

/**
 * The pipeline heartbeat. Invoked every ~5 minutes by the n8n Schedule
 * workflow via POST /api/scheduler/tick. Each task decides internally whether
 * it is due, so missed or doubled ticks are harmless. A Postgres advisory
 * lock guarantees only one tick body runs at a time.
 *
 * Later milestones register more tasks here (monitoring cadence, autopilot,
 * experiments, health snapshot, retrospective).
 */
export async function runTick(trigger = 'n8n_schedule'): Promise<TickSummary> {
  const summary: TickSummary = { runId: null, tasksRun: {}, errors: {} };

  // Single-flight guard
  const [lock] = await db.execute<{ locked: boolean }>(
    sql`SELECT pg_try_advisory_lock(hashtext('scheduler_tick')) AS locked`,
  );
  if (!lock?.locked) {
    summary.skipped = 'tick_in_progress';
    return summary;
  }

  try {
    const [run] = await db
      .insert(schedulerRuns)
      .values({ trigger })
      .returning({ id: schedulerRuns.id });
    summary.runId = run.id;

    const paused = await isAutopilotPaused();
    summary.paused = paused;

    const tasks: TickTask[] = [
      {
        name: 'housekeeping',
        runWhenPaused: true,
        run: () => runHousekeeping(),
      },
      {
        name: 'monitoringCadence',
        runWhenPaused: false,
        run: () => runMonitoringCadence(),
      },
      {
        name: 'autopilot',
        runWhenPaused: false,
        run: () => runAutopilot(),
      },
      {
        name: 'experiments',
        runWhenPaused: false,
        run: () => runExperiments(),
      },
      {
        name: 'healthSnapshot',
        runWhenPaused: true,
        due: () => dueEvery('last_health_snapshot_at', 86_400_000),
        run: () => runHealthSnapshot(),
      },
      {
        name: 'retrospective',
        runWhenPaused: false,
        due: () => dueEvery('last_retrospective_at', 7 * 86_400_000),
        run: () => runRetrospective(),
      },
    ];

    for (const task of tasks) {
      if (paused && !task.runWhenPaused) {
        summary.tasksRun[task.name] = { skipped: 'autopilot_paused' };
        continue;
      }
      try {
        if (task.due && !(await task.due())) {
          summary.tasksRun[task.name] = { skipped: 'not_due' };
          continue;
        }
        summary.tasksRun[task.name] = await task.run();
      } catch (err) {
        summary.errors[task.name] = err instanceof Error ? err.message : String(err);
        console.error(`scheduler task ${task.name} failed:`, err);
      }
    }

    await db
      .update(schedulerRuns)
      .set({
        finishedAt: new Date(),
        tasksRun: summary.tasksRun,
        errors: Object.keys(summary.errors).length > 0 ? summary.errors : null,
      })
      .where(eq(schedulerRuns.id, run.id));
  } finally {
    await db.execute(sql`SELECT pg_advisory_unlock(hashtext('scheduler_tick'))`);
  }

  return summary;
}

export { dueEvery, setSetting };
