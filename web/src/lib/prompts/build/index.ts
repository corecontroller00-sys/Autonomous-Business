/**
 * App-side prompt builders for pipeline phases (all except INGEST, which
 * stays in n8n). Each builder loads its entities from the database, formats
 * the prompt exactly like the retired n8n "Build ... Prompt" Code node did,
 * and returns the complete prompt string ready for triggerClaudePhase.
 */
import type { PhaseName } from '@/lib/n8n/phase-config';
import { buildAnalyzePrompt } from './analyze';
import { buildResearchPrompt } from './research';
import { buildSynthesizePrompt } from './synthesize';
import { buildExecutePrompt } from './execute';
import { buildMonitorPrompt } from './monitor';
import { buildDiagnosePrompt } from './diagnose';
import { buildPlanRevisionPrompt } from './plan-revision';
import { requireId } from './shared';

export { buildAnalyzePrompt, formatAnalyzePrompt } from './analyze';
export type { AnalyzePromptData } from './analyze';
export { buildResearchPrompt, formatResearchPrompt, RESEARCH_GAP_CAP } from './research';
export type { ResearchPromptData, ResearchGapData } from './research';
export { buildSynthesizePrompt, formatSynthesizePrompt } from './synthesize';
export type { SynthesizePromptData, SynthesizeProcessData } from './synthesize';
export { buildExecutePrompt, formatExecutePrompt } from './execute';
export type { ExecutePromptData, ExecuteStepData } from './execute';
export { buildMonitorPrompt, formatMonitorPrompt } from './monitor';
export type { MonitorPromptData, MonitorActionData } from './monitor';
export { buildDiagnosePrompt, formatDiagnosePrompt } from './diagnose';
export type { DiagnosePromptData } from './diagnose';
export { buildPlanRevisionPrompt, formatPlanRevisionPrompt } from './plan-revision';
export type { PlanRevisionPromptData } from './plan-revision';

/**
 * Phases whose prompts are built app-side (INGEST stays in n8n; the weekly
 * RETROSPECTIVE prompt is built by the scheduler in
 * lib/scheduler/retrospective.ts, and the WORKFLOW_GEN prompt is compiled
 * from the editable spec in lib/workflow-designer/prompt.ts — neither is
 * dispatched through this builder).
 */
export type PromptPhase = Exclude<PhaseName, 'ingest' | 'retrospective' | 'workflow_gen'>;

/**
 * Dispatch to the right per-phase builder. Id keys match the callbackPath
 * template placeholders in phase-config.json (and the ids passed to
 * triggerClaudePhase).
 */
export async function buildPromptForPhase(
  phase: PromptPhase,
  ids: Record<string, string>,
): Promise<string> {
  switch (phase) {
    case 'analyze':
      return buildAnalyzePrompt(requireId(ids, 'processId', phase));
    case 'research':
      return buildResearchPrompt(requireId(ids, 'submissionId', phase));
    case 'synthesize':
      return buildSynthesizePrompt(requireId(ids, 'submissionId', phase));
    case 'plan_revision':
      return buildPlanRevisionPrompt(requireId(ids, 'revisionId', phase));
    case 'execute':
      return buildExecutePrompt(requireId(ids, 'executionLogId', phase));
    case 'monitor':
      return buildMonitorPrompt(requireId(ids, 'executionLogId', phase));
    case 'diagnose':
      return buildDiagnosePrompt(
        requireId(ids, 'executionLogId', phase),
        ids.performanceReportId,
      );
    default: {
      const exhaustive: never = phase;
      throw new Error(`No prompt builder for phase: ${exhaustive}`);
    }
  }
}
