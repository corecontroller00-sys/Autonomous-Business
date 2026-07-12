import { z } from 'zod';

// ============================================================================
// workflow_gen callback payload handling.
//
// CRITICAL parser fact (scripts/n8n-nodes/parse-claude-phase.js): the Claude
// Phase Runner SPREADS the parsed result object at the TOP level of the
// callback payload. Claude returns the n8n workflow JSON as THE result
// object, so the workflow's own keys (name/nodes/connections/settings)
// arrive as top-level payload keys alongside spec_id / run_id / phase /
// metadata (idPassthrough is spread LAST so ids can never be clobbered).
// reconstructWorkflowJson() picks the workflow keys back out.
// ============================================================================

export const workflowGenMetadataSchema = z
  .object({
    total_cost_usd: z.number().optional(),
    model_version: z.string().optional(),
    duration_ms: z.number().optional(),
    num_turns: z.number().optional(),
    input_tokens: z.number().optional(),
    output_tokens: z.number().optional(),
  })
  .loose();

/**
 * Lenient envelope: only the fields the route logic needs are typed; the
 * workflow keys and anything else stay untouched on the raw payload. A
 * garbage payload (wrong types everywhere) still parses — the route then
 * fails soft on the missing nodes.
 */
export const workflowGenCallbackSchema = z
  .object({
    spec_id: z.string().optional(),
    library_process_id: z.string().optional(),
    run_id: z.string().optional(),
    phase: z.string().optional(),
    metadata: workflowGenMetadataSchema.optional().catch(undefined),
    error: z.boolean().optional().catch(undefined),
    error_message: z.string().optional().catch(undefined),
  })
  .loose();

export type WorkflowGenCallbackPayload = z.infer<typeof workflowGenCallbackSchema>;

const WORKFLOW_KEYS = ['name', 'nodes', 'connections', 'settings'] as const;

/**
 * Rebuild the generated workflow object from the top-level-spread callback
 * payload. Returns null when there is nothing workflow-shaped to pick
 * (no nodes array) so callers can fail soft.
 */
export function reconstructWorkflowJson(
  payload: Record<string, unknown>,
): Record<string, unknown> | null {
  if (!Array.isArray(payload.nodes)) return null;
  const workflow: Record<string, unknown> = {};
  for (const key of WORKFLOW_KEYS) {
    if (payload[key] !== undefined) workflow[key] = payload[key];
  }
  return workflow;
}

/** Next artifact version: max(existing)+1, starting at 1. */
export function computeNextVersion(existingVersions: number[]): number {
  return existingVersions.reduce((max, v) => (v > max ? v : max), 0) + 1;
}
