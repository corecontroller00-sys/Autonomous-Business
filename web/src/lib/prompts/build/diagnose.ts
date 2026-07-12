/**
 * Phase 07 — DIAGNOSE prompt builder.
 *
 * Ported verbatim from the deployed n8n "Build Diagnosis Prompt" Code node in
 * web/scripts/create-pipeline-workflows.mjs (workflow 42e41a5aa73844509efd).
 * The later fix-diagnose-parse.mjs / fix-monitor-diagnose-parse.mjs only
 * patched the Parse node, not the prompt. prompts/07-diagnose.md matches the
 * deployed prompt.
 *
 * The n8n workflow was triggered with performance_report_id; here the primary
 * key is executionLogId — when performanceReportId is omitted, the latest
 * performance report for that execution log is used.
 */
import { desc, eq } from 'drizzle-orm';
import { db } from '@/lib/db/connection';
import {
  performanceMetrics,
  performanceReports,
  qualitativeSignals,
  slowBurnIndicators,
} from '@/lib/db/schema';
import { JSON_ONLY_HEADER, requireFound } from './shared';

// ---------------------------------------------------------------------------
// Plain data shapes
// ---------------------------------------------------------------------------

export interface DiagnoseMetricData {
  metric_name: string;
  value: string | number;
  expected_value?: string | number | null;
  unit: string;
  statistically_significant?: boolean | null;
}

export interface DiagnoseSignalData {
  source: string;
  content: string;
  sentiment: string;
  objection_type?: string | null;
}

export interface DiagnoseIndicatorData {
  indicator_name: string;
  current_value: string | number;
  previous_value?: string | number | null;
  trend?: string | null;
}

export interface DiagnosePromptData {
  performance_report_id: string;
  execution_log_id: string;
  classification?: string | null;
  data_completeness?: string | null;
  metrics: DiagnoseMetricData[];
  signals: DiagnoseSignalData[];
  indicators: DiagnoseIndicatorData[];
}

// ---------------------------------------------------------------------------
// Pure formatting
// ---------------------------------------------------------------------------

export function formatDiagnosePrompt(data: DiagnosePromptData): string {
  const classification = data.classification || 'unknown';
  const dataCompleteness = data.data_completeness || 'unknown';

  const metricsText = data.metrics
    .map(
      (m) =>
        `- ${m.metric_name}: ${m.value} (expected: ${m.expected_value}) ${m.unit}` +
        (m.statistically_significant ? ' [Significant]' : ' [Not Significant]'),
    )
    .join('\n');

  const signalsText = data.signals
    .map(
      (s) =>
        `- [${s.sentiment}] ${s.source}: ${s.content}` +
        (s.objection_type ? ` (Objection: ${s.objection_type})` : ''),
    )
    .join('\n');

  const indicatorsText = data.indicators
    .map(
      (i) =>
        `- ${i.indicator_name}: ${i.previous_value} -> ${i.current_value} (Trend: ${i.trend})`,
    )
    .join('\n');

  return `You are a Diagnosis Agent for an autonomous business idea testing pipeline. Your job is to analyze performance data and recommend the next action.

## Performance Report Context
- Performance Report ID: ${data.performance_report_id}
- Execution Log ID: ${data.execution_log_id}
- Current Classification: ${classification}
- Data Completeness: ${dataCompleteness}

## Quantitative Metrics

${metricsText || 'No metrics available.'}

## Qualitative Signals

${signalsText || 'No qualitative signals.'}

## Slow Burn Indicators

${indicatorsText || 'No slow burn indicators.'}

## Instructions

Analyze the performance data and produce a diagnosis:

1. **Classification**: Independently classify the results as "working", "partial", "not_working", or "insufficient_data"
2. **Recommendation**: What should happen next?
   - "tweak": Minor adjustments to the current approach (modify step parameters, adjust targeting, etc.)
   - "pivot": Significant change in strategy (different audience, different channel, different value prop)
   - "research": Need more information before deciding (go back to RESEARCH phase)
   - "abandon": The idea is not viable — cut losses
3. **Regression Detection**: Has performance gotten worse compared to previous iterations?
4. **Is Final**: Should this be the last iteration? (true if we should either scale up or abandon)
5. **Hypotheses**: Generate hypotheses about why results look the way they do. Include evidence for and against each.
6. **Change Request**: If recommending tweak or pivot, specify concrete changes to make.

## Output Format

${JSON_ONLY_HEADER}
{
  "classification": "working|partial|not_working|insufficient_data",
  "recommendation": "tweak|pivot|research|abandon",
  "regression_detected": false,
  "is_final": false,
  "hypotheses": [
    {
      "description": "Hypothesis about why results look this way",
      "confidence": 0.7,
      "evidence_for": ["Supporting evidence 1"],
      "evidence_against": ["Counter evidence 1"]
    }
  ],
  "change_request": {
    "changes": [
      {
        "change_type": "modify|add|remove|replace",
        "description": "What to change",
        "rationale": "Why this change should help"
      }
    ]
  }
}`;
}

// ---------------------------------------------------------------------------
// DB wrapper
// ---------------------------------------------------------------------------

export async function buildDiagnosePrompt(
  executionLogId: string,
  performanceReportId?: string,
): Promise<string> {
  let report;
  if (performanceReportId) {
    const [row] = await db
      .select()
      .from(performanceReports)
      .where(eq(performanceReports.id, performanceReportId))
      .limit(1);
    report = requireFound(
      row,
      `DIAGNOSE prompt: performance report ${performanceReportId} not found`,
    );
    if (report.executionLogId !== executionLogId) {
      throw new Error(
        `DIAGNOSE prompt: performance report ${performanceReportId} belongs to execution log ${report.executionLogId}, not ${executionLogId}`,
      );
    }
  } else {
    const [row] = await db
      .select()
      .from(performanceReports)
      .where(eq(performanceReports.executionLogId, executionLogId))
      .orderBy(desc(performanceReports.createdAt))
      .limit(1);
    report = requireFound(
      row,
      `DIAGNOSE prompt: no performance report found for execution log ${executionLogId}`,
    );
  }

  const [metricRows, signalRows, indicatorRows] = await Promise.all([
    db
      .select()
      .from(performanceMetrics)
      .where(eq(performanceMetrics.reportId, report.id)),
    db
      .select()
      .from(qualitativeSignals)
      .where(eq(qualitativeSignals.reportId, report.id)),
    db
      .select()
      .from(slowBurnIndicators)
      .where(eq(slowBurnIndicators.reportId, report.id)),
  ]);

  return formatDiagnosePrompt({
    performance_report_id: report.id,
    execution_log_id: report.executionLogId,
    classification: report.classification,
    data_completeness: report.dataCompleteness,
    metrics: metricRows.map((m) => ({
      metric_name: m.metricName,
      value: m.value,
      expected_value: m.expectedValue,
      unit: m.unit,
      statistically_significant: m.statisticallySignificant,
    })),
    signals: signalRows.map((s) => ({
      source: s.source,
      content: s.content,
      sentiment: s.sentiment,
      objection_type: s.objectionType,
    })),
    indicators: indicatorRows.map((i) => ({
      indicator_name: i.indicatorName,
      current_value: i.currentValue,
      previous_value: i.previousValue,
      trend: i.trend,
    })),
  });
}
