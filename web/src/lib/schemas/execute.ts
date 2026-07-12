import { z } from 'zod';

// ============================================================================
// Phase 05 EXECUTE — Zod schemas
// ============================================================================

// Accept both structured artifacts and plain strings (Claude may return either)
const artifactItemSchema = z.union([
  z.object({
    type: z.string(),
    url_or_path: z.string(),
    created_at: z.string().optional(),
  }),
  z.string().transform((s) => ({ type: 'unknown', url_or_path: s })),
]);

export const executionActionSchema = z.object({
  step_id: z.string().uuid(),
  action_taken: z.string().min(1),
  parameters: z.record(z.string(), z.unknown()).optional(),
  artifacts: z.array(artifactItemSchema).default([]),
  result: z.enum(['success', 'partial', 'failed', 'skipped', 'blocked']),
  error_detail: z.string().optional(),
  cost_usd: z.number().min(0).default(0),
  duration_seconds: z.number().int().min(0).optional(),
  pii_handled: z.boolean().default(false),
  budget_authorization_id: z.string().uuid().optional(),
});

export const executeCallbackPayloadSchema = z.object({
  execution_log_id: z.string().uuid(),
  actions: z.array(executionActionSchema),
  completed: z.boolean().default(false), // true when all steps done
  total_spend_usd: z.number().min(0).default(0),
  metadata: z
    .object({
      duration_ms: z.number().optional(),
      total_cost_usd: z.number().optional(),
      model_version: z.string().optional(),
      input_tokens: z.number().optional(),
      output_tokens: z.number().optional(),
    })
    .optional(),
  error: z.boolean().optional(),
  error_message: z.string().optional(),
});

// TypeScript types
export type ExecutionAction = z.infer<typeof executionActionSchema>;
export type ExecuteCallbackPayload = z.infer<typeof executeCallbackPayloadSchema>;
