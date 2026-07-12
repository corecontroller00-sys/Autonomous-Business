/**
 * Phase 05 — EXECUTE prompt builder.
 *
 * Ported from the deployed n8n "Build Execution Prompt" Code node in
 * web/scripts/fix-execute-prompt.mjs (workflow c9eb0255fd92453797ae), which
 * supersedes the original in create-pipeline-workflows.mjs:
 *   - each step now shows its "[Step ID: <uuid>]" so Claude can echo exact
 *     step_id values back
 *   - success_criteria falls back to 'N/A'
 *   - the JSON example drops the "error_detail" field and uses a concrete
 *     "result": "success" value, with a CRITICAL output-format header
 * prompts/05-execute.md is an export of the fixed deployed prompt.
 */
import { asc, eq } from 'drizzle-orm';
import { db } from '@/lib/db/connection';
import { executionLogs, executionPlaybooks, playbookSteps } from '@/lib/db/schema';
import { requireFound } from './shared';

// ---------------------------------------------------------------------------
// Plain data shapes
// ---------------------------------------------------------------------------

export interface ExecuteStepData {
  id: string;
  step_number: number;
  action: string;
  tools_required?: unknown;
  automation_tier: string | null;
  success_criteria?: string | null;
  estimated_cost_usd?: string | number | null;
  fallback?: string | null;
  dependencies?: unknown;
  data_handling?: string | null;
}

export interface ExecutePromptData {
  execution_log_id: string;
  playbook_id: string;
  budget_cap_usd?: string | number | null;
  time_budget_days?: number | null;
  steps: ExecuteStepData[];
}

// ---------------------------------------------------------------------------
// Pure formatting
// ---------------------------------------------------------------------------

export function formatExecutePrompt(data: ExecutePromptData): string {
  const budgetCap = data.budget_cap_usd || 200;
  const timeBudget = data.time_budget_days || 14;

  const stepsText = data.steps
    .map(
      (s) =>
        `${s.step_number}. [Step ID: ${s.id}] **${s.action}**\n` +
        `   Tools: ${JSON.stringify(s.tools_required || [])}\n` +
        `   Automation: ${s.automation_tier}\n` +
        `   Success Criteria: ${s.success_criteria || 'N/A'}\n` +
        `   Est. Cost: $${s.estimated_cost_usd || 0}\n` +
        `   Fallback: ${s.fallback || 'N/A'}\n` +
        `   Dependencies: ${JSON.stringify(s.dependencies || [])}\n` +
        `   Data Handling: ${s.data_handling || 'none'}`,
    )
    .join('\n\n');

  return `You are an Execution Agent for an autonomous business idea testing pipeline. Your job is to simulate executing each playbook step and report realistic results.

## Execution Context
- Execution Log ID: ${data.execution_log_id}
- Playbook ID: ${data.playbook_id}
- Budget Cap: $${budgetCap}
- Time Budget: ${timeBudget} days

## Playbook Steps

${stepsText || 'No steps defined.'}

## Instructions

For each step in the playbook:
1. Simulate executing the step based on its action description, tools, and automation tier
2. Report what action was taken, any parameters used, artifacts produced, and the result
3. Track costs and duration realistically
4. If a step fails, use the fallback strategy
5. Respect dependency ordering — skip steps whose dependencies failed
6. Stay within the budget cap

Result values: "success" (completed as planned), "partial" (partially completed), "failed" (could not complete), "skipped" (dependency not met), "blocked" (needs human intervention)

## CRITICAL: Output Format

Return ONLY valid JSON, no markdown fences, no extra text:
{
  "actions": [
    {
      "step_id": "<EXACT step ID UUID from above>",
      "action_taken": "Description of what was done",
      "parameters": {},
      "artifacts": [],
      "result": "success",
      "cost_usd": 0,
      "duration_seconds": 60,
      "pii_handled": false
    }
  ],
  "completed": true,
  "total_spend_usd": 0
}

IMPORTANT: Use the EXACT Step ID UUIDs shown in brackets above for each step_id field.`;
}

// ---------------------------------------------------------------------------
// DB wrapper
// ---------------------------------------------------------------------------

export async function buildExecutePrompt(executionLogId: string): Promise<string> {
  const [row] = await db
    .select({
      executionLogId: executionLogs.id,
      playbookId: executionPlaybooks.id,
      budgetCapUsd: executionPlaybooks.budgetCapUsd,
      timeBudgetDays: executionPlaybooks.timeBudgetDays,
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
    `EXECUTE prompt: execution log ${executionLogId} not found (or missing playbook)`,
  );

  const stepRows = await db
    .select()
    .from(playbookSteps)
    .where(eq(playbookSteps.playbookId, found.playbookId))
    .orderBy(asc(playbookSteps.stepNumber));

  return formatExecutePrompt({
    execution_log_id: found.executionLogId,
    playbook_id: found.playbookId,
    budget_cap_usd: found.budgetCapUsd,
    time_budget_days: found.timeBudgetDays,
    steps: stepRows.map((s) => ({
      id: s.id,
      step_number: s.stepNumber,
      action: s.action,
      tools_required: s.toolsRequired,
      automation_tier: s.automationTier,
      success_criteria: s.successCriteria,
      estimated_cost_usd: s.estimatedCostUsd,
      fallback: s.fallback,
      dependencies: s.dependencies,
      data_handling: s.dataHandling,
    })),
  });
}
