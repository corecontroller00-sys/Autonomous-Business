// Weekly LLM pipeline retrospective — builds a prompt from the last 7 daily
// health snapshots + the last 20 failure audit events and ships it through
// the generic Claude Phase Runner (phase 'retrospective', webhook
// 'claude-phase'). Results land at /api/scheduler/retrospective/callback and
// are stored in pipeline_retrospectives. Suggestions are surfaced on the
// /health page ONLY — they are never auto-applied.

import { desc, gte, like, and } from 'drizzle-orm';
import { db } from '@/lib/db/connection';
import { pipelineHealthSnapshots, auditLog } from '@/lib/db/schema';
import { triggerClaudePhase } from '@/lib/n8n/webhook-client';
import { setSetting } from './settings';

const SNAPSHOT_COUNT = 7;
const FAILURE_COUNT = 20;

// ---------------------------------------------------------------------------
// Pure prompt formatting (mirrors prompts/09-retrospective.md)
// ---------------------------------------------------------------------------

export interface RetrospectiveSnapshotData {
  periodEnd: string;
  metrics: unknown;
}

export interface RetrospectiveFailureData {
  eventType: string;
  entityType: string;
  stage: string | null;
  createdAt: string;
  metadata: unknown;
}

export interface RetrospectivePromptData {
  snapshots: RetrospectiveSnapshotData[];
  failures: RetrospectiveFailureData[];
}

export function formatRetrospectivePrompt(data: RetrospectivePromptData): string {
  const snapshotsText =
    data.snapshots.length > 0
      ? data.snapshots
          .map(
            (s, i) =>
              `### Snapshot ${i + 1} (period ending ${s.periodEnd})\n` +
              JSON.stringify(s.metrics),
          )
          .join('\n\n')
      : 'No health snapshots recorded yet.';

  const failuresText =
    data.failures.length > 0
      ? data.failures
          .map(
            (f, i) =>
              `${i + 1}. [${f.createdAt}] ${f.eventType} (${f.entityType}` +
              `${f.stage ? `, stage: ${f.stage}` : ''})` +
              `${f.metadata ? ` — ${JSON.stringify(f.metadata)}` : ''}`,
          )
          .join('\n')
      : 'No failure events in the review window.';

  return `You are reviewing an autonomous business-testing pipeline's health trends. The pipeline ingests business-idea videos, analyzes gaps, researches them, synthesizes execution playbooks, executes and monitors them, and iterates. You are given the last ${SNAPSHOT_COUNT} daily health snapshots and the last ${FAILURE_COUNT} failure audit events.

## Daily Health Snapshots (oldest first)

${snapshotsText}

## Recent Failure Events (newest first)

${failuresText}

## Instructions

Review the trends and failures above and produce prioritized improvement suggestions for the pipeline operators:

1. Look for degrading trends across snapshots (rising failure rates, rising costs, growing gate latency, falling research coverage or citation verification).
2. Look for recurring failure patterns in the audit events (same stage, same event type).
3. For each finding, propose one concrete, actionable improvement.
4. Priority 1 is most urgent, 5 is least. Suggest at most 10 items.
5. Cite the specific numbers or events that motivated each suggestion in \`evidence\`.

Suggestions are surfaced to a human dashboard for review — they are never applied automatically, so favor clear diagnosis over caution.

## Output Format

Return ONLY a JSON object (no markdown fences):
{
  "summary": "One-paragraph overall assessment of pipeline health this week",
  "suggestions": [
    {
      "priority": 1,
      "area": "monitor|costs|gates|research|library|citations|scheduler|other",
      "observation": "What the data shows",
      "suggestion": "Concrete improvement to make",
      "evidence": "Specific numbers/events from the snapshots or failures"
    }
  ]
}`;
}

// ---------------------------------------------------------------------------
// Tick task
// ---------------------------------------------------------------------------

export interface RetrospectiveSummary {
  triggered: boolean;
  snapshotCount: number;
  failureCount: number;
}

export async function runRetrospective(): Promise<RetrospectiveSummary> {
  const sevenDaysAgo = new Date(Date.now() - 7 * 86_400_000);

  const snapshotRows = await db
    .select({
      periodEnd: pipelineHealthSnapshots.periodEnd,
      metrics: pipelineHealthSnapshots.metrics,
    })
    .from(pipelineHealthSnapshots)
    .orderBy(desc(pipelineHealthSnapshots.periodEnd))
    .limit(SNAPSHOT_COUNT);

  const failureRows = await db
    .select({
      eventType: auditLog.eventType,
      entityType: auditLog.entityType,
      stage: auditLog.stage,
      createdAt: auditLog.createdAt,
      metadata: auditLog.metadata,
    })
    .from(auditLog)
    .where(and(like(auditLog.eventType, '%\\_failed'), gte(auditLog.createdAt, sevenDaysAgo)))
    .orderBy(desc(auditLog.createdAt))
    .limit(FAILURE_COUNT);

  const prompt = formatRetrospectivePrompt({
    // Reverse so snapshots read oldest → newest, matching the prompt header.
    snapshots: snapshotRows.reverse().map((s) => ({
      periodEnd: s.periodEnd.toISOString(),
      metrics: s.metrics,
    })),
    failures: failureRows.map((f) => ({
      eventType: f.eventType,
      entityType: f.entityType,
      stage: f.stage,
      createdAt: f.createdAt.toISOString(),
      metadata: f.metadata,
    })),
  });

  // Empty ids: the retrospective callback path has no {id} placeholders, and
  // triggerClaudePhase's run_id falls back to `retrospective_run_<ts>`.
  const triggered = await triggerClaudePhase({
    phase: 'retrospective',
    ids: {},
    prompt,
  });

  // Only advance the weekly marker after a successful trigger, so a dead n8n
  // retries on the next tick instead of silently skipping a week.
  if (triggered) {
    await setSetting('last_retrospective_at', new Date().toISOString(), 'scheduler');
  }

  return {
    triggered,
    snapshotCount: snapshotRows.length,
    failureCount: failureRows.length,
  };
}
