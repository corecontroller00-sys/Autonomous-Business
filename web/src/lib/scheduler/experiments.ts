// Experiment advancement — concludes running playbook_experiments once every
// variant has observed performance data. Winner adoption is NOT applied
// directly: it flows through an iteration_continuation approval gate so the
// same autonomy policy / autopilot machinery decides (or a human does).
//
// Simplifications (documented, deliberate):
// - "Best value" assumes higher-is-better for the shared primary metric.
// - The observation window uses the channel type from the playbook's
//   mvt.channel_type (or mvt.channel) when present; otherwise the 'default'
//   3-day window from lib/monitor/observation-windows applies. Window age is
//   measured from the execution log's completedAt (startedAt when the log
//   never recorded completion).

import { and, desc, eq, gt } from 'drizzle-orm';
import { db } from '@/lib/db/connection';
import {
  playbookExperiments,
  executionPlaybooks,
  executionLogs,
  performanceReports,
  performanceMetrics,
  approvalGates,
} from '@/lib/db/schema';
import { logAudit } from '@/lib/audit/log';
import { createApprovalGate } from '@/lib/orchestrator/transitions';
import { isObservationWindowMet } from '@/lib/monitor/observation-windows';

// ---------------------------------------------------------------------------
// Pure winner-picking logic
// ---------------------------------------------------------------------------

export interface VariantMetrics {
  playbookId: string;
  metrics: { name: string; value: number; significant: boolean }[];
}

/** Relative tie threshold: winners within 5% of the runner-up are inconclusive. */
const TIE_THRESHOLD = 0.05;

/**
 * Pick the winning variant.
 *
 * - Primary metric = first metric name of the first variant that ALL variants
 *   share. No shared metric → inconclusive.
 * - Each variant's representative value for that metric prefers rows marked
 *   statistically significant (first significant row, else first row).
 * - Best (highest) value wins; if the runner-up is within 5% relative of the
 *   best, the experiment is inconclusive.
 */
export function pickWinner(
  variants: VariantMetrics[],
): { winnerId: string } | 'inconclusive' {
  if (variants.length < 2) return 'inconclusive';

  // First metric name common to all variants, in first-variant order.
  const sharedMetric = variants[0].metrics
    .map((m) => m.name)
    .find((name) => variants.every((v) => v.metrics.some((m) => m.name === name)));
  if (!sharedMetric) return 'inconclusive';

  const scored = variants.map((v) => {
    const rows = v.metrics.filter((m) => m.name === sharedMetric);
    const row = rows.find((m) => m.significant) ?? rows[0];
    return { playbookId: v.playbookId, value: row.value };
  });

  scored.sort((a, b) => b.value - a.value);
  const [best, second] = scored;

  // Tie check (relative to the best value; identical values always tie).
  const denom = Math.abs(best.value);
  const diff = best.value - second.value;
  if (denom === 0 ? diff === 0 : diff / denom <= TIE_THRESHOLD) {
    return 'inconclusive';
  }

  return { winnerId: best.playbookId };
}

// ---------------------------------------------------------------------------
// Tick task
// ---------------------------------------------------------------------------

export interface ExperimentsSummary {
  evaluated: number;
  completed: number;
  inconclusive: number;
  gatesCreated: number;
  skipped: Record<string, number>;
}

function channelTypeFromMvt(mvt: unknown): string {
  if (mvt && typeof mvt === 'object') {
    const rec = mvt as Record<string, unknown>;
    const ch = rec.channel_type ?? rec.channel;
    if (typeof ch === 'string' && ch.length > 0) return ch;
  }
  return 'default';
}

export async function runExperiments(): Promise<ExperimentsSummary> {
  const summary: ExperimentsSummary = {
    evaluated: 0,
    completed: 0,
    inconclusive: 0,
    gatesCreated: 0,
    skipped: {},
  };
  const skip = (reason: string) => {
    summary.skipped[reason] = (summary.skipped[reason] ?? 0) + 1;
  };

  const running = await db
    .select()
    .from(playbookExperiments)
    .where(eq(playbookExperiments.status, 'running'))
    .orderBy(playbookExperiments.createdAt);

  for (const experiment of running) {
    summary.evaluated++;

    try {
      const variants = await db
        .select()
        .from(executionPlaybooks)
        .where(eq(executionPlaybooks.experimentId, experiment.id));

      if (variants.length < 2) {
        skip('fewer_than_two_variants');
        continue;
      }

      // For each variant: latest execution log → latest performance report →
      // its metrics. Every variant needs a report AND a met observation window.
      const variantData: VariantMetrics[] = [];
      let ready = true;

      for (const variant of variants) {
        const [execLog] = await db
          .select()
          .from(executionLogs)
          .where(eq(executionLogs.playbookId, variant.id))
          .orderBy(desc(executionLogs.startedAt))
          .limit(1);

        if (!execLog) {
          ready = false;
          skip('variant_without_execution');
          break;
        }

        const [report] = await db
          .select()
          .from(performanceReports)
          .where(eq(performanceReports.executionLogId, execLog.id))
          .orderBy(desc(performanceReports.createdAt))
          .limit(1);

        if (!report) {
          ready = false;
          skip('variant_without_report');
          break;
        }

        const windowAnchor = execLog.completedAt ?? execLog.startedAt;
        if (!isObservationWindowMet(channelTypeFromMvt(variant.mvt), windowAnchor)) {
          ready = false;
          skip('observation_window_not_met');
          break;
        }

        const metricRows = await db
          .select()
          .from(performanceMetrics)
          .where(eq(performanceMetrics.reportId, report.id));

        variantData.push({
          playbookId: variant.id,
          metrics: metricRows.map((m) => ({
            name: m.metricName,
            value: Number(m.value),
            significant: m.statisticallySignificant ?? false,
          })),
        });
      }

      if (!ready) continue;

      const outcome = pickWinner(variantData);
      const isWinner = outcome !== 'inconclusive';
      const winnerPlaybookId = isWinner ? outcome.winnerId : null;

      await db
        .update(playbookExperiments)
        .set({
          status: isWinner ? 'completed' : 'inconclusive',
          winnerPlaybookId,
        })
        .where(eq(playbookExperiments.id, experiment.id));

      await logAudit({
        eventType: 'autopilot_experiment_concluded',
        entityType: 'playbook_experiment',
        entityId: experiment.id,
        stage: 'iterate',
        actor: 'autopilot',
        oldValue: { status: 'running' },
        newValue: {
          status: isWinner ? 'completed' : 'inconclusive',
          winnerPlaybookId,
        },
        metadata: {
          submissionId: experiment.submissionId,
          testVariable: experiment.testVariable,
          variantCount: variantData.length,
        },
      });

      if (isWinner) summary.completed++;
      else summary.inconclusive++;

      // Winner adoption goes through the standard gate/autonomy machinery —
      // one iteration_continuation gate, and only if the submission has no
      // pending (unexpired) gate already.
      if (isWinner && experiment.submissionId) {
        const [pendingGate] = await db
          .select({ id: approvalGates.id })
          .from(approvalGates)
          .where(
            and(
              eq(approvalGates.submissionId, experiment.submissionId),
              eq(approvalGates.status, 'pending'),
              gt(approvalGates.expiresAt, new Date()),
            ),
          )
          .limit(1);

        if (pendingGate) {
          skip('pending_gate_exists');
        } else {
          await createApprovalGate(experiment.submissionId, 'iteration_continuation', {
            what: 'Adopt experiment winner',
            why: `Experiment on "${experiment.testVariable}" concluded with a winning variant`,
            experimentId: experiment.id,
            winnerPlaybookId,
            recommendation: 'tweak',
            iterationNumber: experiment.iterationNumber,
            hypothesis: experiment.hypothesis,
          });
          summary.gatesCreated++;
        }
      }
    } catch (err) {
      skip('error');
      console.error(`experiments: failed evaluating experiment ${experiment.id}:`, err);
    }
  }

  return summary;
}
