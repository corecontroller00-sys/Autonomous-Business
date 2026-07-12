/**
 * Phase 04.5 — PLAN REVISION (automation assessment) prompt builder.
 *
 * Ported verbatim from the deployed n8n "Build Plan Revision Prompt" Code
 * node in web/scripts/create-plan-revision-workflow.mjs (workflow
 * 1d18aeba3b1949718490). prompts/08-iterate-plan-revision.md matches the
 * deployed prompt.
 *
 * The n8n workflow received playbook_id in the webhook body; here the
 * playbook is resolved from the revision row.
 */
import { asc, eq } from 'drizzle-orm';
import { db } from '@/lib/db/connection';
import {
  executionPlaybooks,
  playbookSteps,
  revisions,
  toolRegistry,
} from '@/lib/db/schema';
import { requireFound } from './shared';

// ---------------------------------------------------------------------------
// Plain data shapes
// ---------------------------------------------------------------------------

export interface PlanRevisionStepData {
  step_number: number;
  action: string;
  tools_required?: unknown;
  automation_tier: string | null;
  estimated_cost_usd?: string | number | null;
  data_handling?: string | null;
  success_criteria?: string | null;
  fallback?: string | null;
}

export interface PlanRevisionToolData {
  tool_name: string;
  n8n_node_type?: string | null;
  credential_key?: string | null;
}

export interface PlanRevisionPromptData {
  playbook: {
    mvt?: unknown;
    budget_cap_usd?: string | number | null;
    time_budget_days?: number | null;
  };
  steps: PlanRevisionStepData[];
  tools: PlanRevisionToolData[];
}

// ---------------------------------------------------------------------------
// Pure formatting
// ---------------------------------------------------------------------------

export function formatPlanRevisionPrompt(data: PlanRevisionPromptData): string {
  const { playbook, steps, tools } = data;

  const stepsText = steps
    .map(
      (s) => `Step ${s.step_number}: ${s.action}
  Tools Required: ${JSON.stringify(s.tools_required || [])}
  Automation Tier (claimed): ${s.automation_tier}
  Estimated Cost: $${s.estimated_cost_usd}
  Data Handling: ${s.data_handling}
  Success Criteria: ${s.success_criteria || 'none'}
  Fallback: ${s.fallback || 'none'}`,
    )
    .join('\n\n');

  const toolsText =
    tools.length > 0
      ? tools
          .map(
            (t) =>
              `- ${t.tool_name} (n8n node: ${t.n8n_node_type || 'unknown'}, credential_key: ${t.credential_key || 'none'})`,
          )
          .join('\n')
      : 'No tools registered yet. Assess all steps as needing setup or manual.';

  return `You are a technical automation architect. Your job is to take an approved business-testing playbook and assess which steps can be automated via n8n workflow nodes, which need manual intervention, and which need credential setup.

## PLAYBOOK
MVT (Minimum Viable Test): ${JSON.stringify(playbook.mvt || {}, null, 2)}
Budget Cap: $${playbook.budget_cap_usd || 'unknown'}
Time Budget: ${playbook.time_budget_days || 'unknown'} days

## PLAYBOOK STEPS
${stepsText}

## AVAILABLE TOOL REGISTRY
${toolsText}

## YOUR TASK
For each playbook step, produce an automation assessment. Return a JSON object with this exact structure:

{
  "automation_assessment": [
    {
      "step_number": 1,
      "original_tier": "full",
      "assessed_tier": "full",
      "matched_tool": "webflow" or null,
      "credential_available": true,
      "status": "ready",
      "n8n_node_config": { "node_type": "n8n-nodes-base.httpRequest", "parameters": {} },
      "reason": "Brief explanation"
    }
  ],
  "workflow_json": {
    "description": "High-level workflow structure",
    "nodes": ["list of n8n node types needed"],
    "estimated_execution_time_minutes": 5
  },
  "estimated_cost_usd": 25.50,
  "change_summary": "Brief summary of automation assessment"
}

Rules:
- assessed_tier must be one of: "full", "semi", "manual"
- status must be one of: "ready" (can run now), "needs_setup" (tool exists but needs credentials), "manual" (no automation possible)
- If a tool is in the registry and has credentials, mark as "ready"
- If a tool is in the registry but no credentials, mark as "needs_setup"
- If no matching tool exists, mark as "manual" and set matched_tool to null
- Be conservative — if you're unsure about automation, mark as "semi" or "manual"
- estimated_cost_usd should be your revised estimate based on automation assessment
- Return ONLY the JSON object, no other text`;
}

// ---------------------------------------------------------------------------
// DB wrapper
// ---------------------------------------------------------------------------

export async function buildPlanRevisionPrompt(revisionId: string): Promise<string> {
  const [revision] = await db
    .select()
    .from(revisions)
    .where(eq(revisions.id, revisionId))
    .limit(1);

  const foundRevision = requireFound(
    revision,
    `PLAN_REVISION prompt: revision ${revisionId} not found`,
  );

  const [playbook] = await db
    .select()
    .from(executionPlaybooks)
    .where(eq(executionPlaybooks.id, foundRevision.playbookId))
    .limit(1);

  const foundPlaybook = requireFound(
    playbook,
    `PLAN_REVISION prompt: playbook ${foundRevision.playbookId} not found for revision ${revisionId}`,
  );

  const [stepRows, toolRows] = await Promise.all([
    db
      .select()
      .from(playbookSteps)
      .where(eq(playbookSteps.playbookId, foundPlaybook.id))
      .orderBy(asc(playbookSteps.stepNumber)),
    db.select().from(toolRegistry).where(eq(toolRegistry.active, true)),
  ]);

  return formatPlanRevisionPrompt({
    playbook: {
      mvt: foundPlaybook.mvt,
      budget_cap_usd: foundPlaybook.budgetCapUsd,
      time_budget_days: foundPlaybook.timeBudgetDays,
    },
    steps: stepRows.map((s) => ({
      step_number: s.stepNumber,
      action: s.action,
      tools_required: s.toolsRequired,
      automation_tier: s.automationTier,
      estimated_cost_usd: s.estimatedCostUsd,
      data_handling: s.dataHandling,
      success_criteria: s.successCriteria,
      fallback: s.fallback,
    })),
    tools: toolRows.map((t) => ({
      tool_name: t.toolName,
      n8n_node_type: t.n8nNodeType,
      credential_key: t.credentialKey,
    })),
  });
}
