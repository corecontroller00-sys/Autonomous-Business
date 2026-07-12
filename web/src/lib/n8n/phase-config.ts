import rawConfig from './phase-config.json';

export type PhaseName =
  | 'ingest'
  | 'analyze'
  | 'research'
  | 'synthesize'
  | 'plan_revision'
  | 'execute'
  | 'monitor'
  | 'diagnose'
  // Weekly pipeline self-review. Not a submission phase — it rides the same
  // generic Claude Phase Runner ("claude-phase" webhook) but is triggered by
  // the scheduler (lib/scheduler/retrospective.ts) and its callback path has
  // no {id} placeholders (resolveCallbackPath is a no-op for it).
  | 'retrospective'
  // Workflow Process Designer generation. Not a submission phase — the prompt
  // is compiled per-spec from the editable WorkflowSpec
  // (lib/workflow-designer/prompt.ts), not via the buildPromptForPhase
  // dispatcher; prompts/10-workflow-gen.md documents the contract.
  | 'workflow_gen';

export interface PhaseConfig {
  maxTurns: number;
  timeoutSeconds: number;
  model: string;
  webhookPath: string;
  callbackPath: string;
  promptTemplate: string;
  stuckAfterMinutes: number;
}

const config = rawConfig as Record<PhaseName, PhaseConfig>;

export const PHASE_NAMES = Object.keys(config) as PhaseName[];

export function getPhaseConfig(phase: PhaseName): PhaseConfig {
  const entry = config[phase];
  if (!entry) {
    throw new Error(`Unknown pipeline phase: ${phase}`);
  }
  return entry;
}

/**
 * Resolve the callback path template (e.g. "/api/submissions/{submissionId}/callback")
 * against concrete entity ids.
 */
export function resolveCallbackPath(
  phase: PhaseName,
  ids: Record<string, string>,
): string {
  return getPhaseConfig(phase).callbackPath.replace(
    /\{(\w+)\}/g,
    (_, key: string) => {
      const value = ids[key];
      if (!value) {
        throw new Error(`Missing id "${key}" for ${phase} callback path`);
      }
      return value;
    },
  );
}
