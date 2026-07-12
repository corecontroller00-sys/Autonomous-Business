/**
 * Phase 06 — MONITOR prompt builder.
 *
 * Ported verbatim from the deployed n8n "Build Monitor Prompt" Code node in
 * web/scripts/create-pipeline-workflows.mjs (workflow af0da08ab04f4b0cb0e4).
 * The later fix-monitor-diagnose-parse.mjs only patched the Parse node, not
 * the prompt. prompts/06-monitor.md matches the deployed prompt.
 */
import { eq } from 'drizzle-orm';
import { db } from '@/lib/db/connection';
import { executionActions, executionLogs, executionPlaybooks } from '@/lib/db/schema';
import { JSON_ONLY_HEADER, requireFound } from './shared';

// ---------------------------------------------------------------------------
// Plain data shapes
// ---------------------------------------------------------------------------

export interface MonitorActionData {
  action_taken: string;
  result: string;
  cost_usd?: string | number | null;
  artifacts?: unknown;
}

export interface MonitorPromptData {
  execution_log_id: string;
  playbook_id: string;
  total_spend_usd?: string | number | null;
  status?: string | null;
  actions: MonitorActionData[];
}

// ---------------------------------------------------------------------------
// Pure formatting
// ---------------------------------------------------------------------------

export function formatMonitorPrompt(data: MonitorPromptData): string {
  const totalSpend = data.total_spend_usd || 0;
  const status = data.status || 'unknown';

  const actionsText = data.actions
    .map(
      (a, i) =>
        `${i + 1}. Action: ${a.action_taken}\n` +
        `   Result: ${a.result}\n` +
        `   Cost: $${a.cost_usd || 0}\n` +
        `   Artifacts: ${JSON.stringify(a.artifacts || [])}`,
    )
    .join('\n\n');

  return `You are a Monitoring Agent for an autonomous business idea testing pipeline. Your job is to evaluate execution results and produce a performance assessment.

## Execution Context
- Execution Log ID: ${data.execution_log_id}
- Playbook ID: ${data.playbook_id}
- Total Spend: $${totalSpend}
- Execution Status: ${status}

## Execution Actions

${actionsText || 'No actions recorded.'}

## Instructions

Evaluate the execution results and produce a comprehensive performance report:

1. **Observation Window**: Determine the time window and whether sufficient data has been collected
2. **Quantitative Metrics**: Extract or infer measurable metrics from the execution results. Include expected values based on the playbook success criteria. Note sample sizes and statistical significance.
3. **Qualitative Signals**: Identify any qualitative feedback from emails, comments, DMs, surveys, etc.
4. **Slow Burn Indicators**: Track trends that may take time to manifest — engagement growth, word-of-mouth, repeat interest
5. **Data Completeness**: Rate as "full" (all data available), "partial" (some gaps), "minimal" (very little data)
6. **Classification**: Rate the overall result:
   - "not_enough_data": Cannot make a determination yet
   - "not_working": Clear failure signals
   - "ambiguous": Mixed signals, needs more time/data
   - "working": Clear positive signals

## Output Format

${JSON_ONLY_HEADER}
{
  "observation_window": {
    "start": "2026-03-01T00:00:00Z",
    "end": "2026-03-05T00:00:00Z",
    "sufficient": true
  },
  "quantitative_metrics": [
    {
      "metric_name": "conversion_rate",
      "value": 2.5,
      "expected_value": 5,
      "unit": "percent|count|usd|ratio",
      "sample_size": 100,
      "statistically_significant": false
    }
  ],
  "qualitative_signals": [
    {
      "source": "email_reply|comment|dm|survey|other",
      "content": "Description of the signal",
      "sentiment": "positive|neutral|negative"
    }
  ],
  "slow_burn_indicators": [
    {
      "indicator_name": "weekly_signups",
      "current_value": 5,
      "previous_value": 3,
      "trend": "up|flat|down|insufficient_data"
    }
  ],
  "data_completeness": "full|partial|minimal",
  "classification": "not_enough_data|not_working|ambiguous|working"
}`;
}

// ---------------------------------------------------------------------------
// DB wrapper
// ---------------------------------------------------------------------------

export async function buildMonitorPrompt(executionLogId: string): Promise<string> {
  const [row] = await db
    .select({
      executionLogId: executionLogs.id,
      playbookId: executionLogs.playbookId,
      totalSpendUsd: executionLogs.totalSpendUsd,
      status: executionLogs.status,
      submissionId: executionPlaybooks.submissionId,
    })
    .from(executionLogs)
    .innerJoin(
      executionPlaybooks,
      eq(executionPlaybooks.id, executionLogs.playbookId),
    )
    .where(eq(executionLogs.id, executionLogId))
    .limit(1);

  const found = requireFound(
    row,
    `MONITOR prompt: execution log ${executionLogId} not found (or missing playbook)`,
  );

  const actionRows = await db
    .select()
    .from(executionActions)
    .where(eq(executionActions.executionLogId, executionLogId));

  return formatMonitorPrompt({
    execution_log_id: found.executionLogId,
    playbook_id: found.playbookId,
    total_spend_usd: found.totalSpendUsd,
    status: found.status,
    actions: actionRows.map((a) => ({
      action_taken: a.actionTaken,
      result: a.result,
      cost_usd: a.costUsd,
      artifacts: a.artifacts,
    })),
  });
}
