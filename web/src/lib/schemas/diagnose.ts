import { z } from 'zod';

// ============================================================================
// Phase 07 DIAGNOSE — Zod schemas
// ============================================================================

export const hypothesisSchema = z.object({
  description: z.string().min(1),
  confidence: z.number().min(0).max(1),
  test_cost_usd: z.number().min(0).optional(),
  test_time_hours: z.number().min(0).optional(),
  evidence_for: z.array(z.string()).default([]),
  evidence_against: z.array(z.string()).default([]),
});

export const changeRequestSchema = z.object({
  changes: z.array(
    z.object({
      step_id: z.string().uuid().optional(),
      change_type: z.enum(['add', 'modify', 'remove', 'reorder']),
      description: z.string().min(1),
      rationale: z.string().min(1),
    }),
  ),
});

export const gapAddendumSchema = z.object({
  gaps: z.array(
    z.object({
      stage: z.string().min(1),
      description: z.string().min(1),
      // Must match the gaps table check constraint (1-5) and the ANALYZE
      // rubric. Clamped rather than rejected — an out-of-range severity from
      // the model must not discard the whole diagnosis.
      severity: z
        .number()
        .transform((n) => Math.min(5, Math.max(1, Math.round(n)))),
      researchability: z
        .enum(['high', 'medium', 'low', 'experiment_only'])
        .catch('medium'),
    }),
  ),
});

export const diagnoseCallbackPayloadSchema = z.object({
  submission_id: z.string().uuid(),
  performance_report_id: z.string().uuid(),
  execution_log_id: z.string().uuid(),
  classification: z.enum(['working', 'partial', 'not_working', 'insufficient_data']),
  recommendation: z.enum(['tweak', 'pivot', 'research', 'abandon']),
  regression_detected: z.boolean().default(false),
  regression_vs_iteration: z.number().int().optional(),
  abandon_criteria_triggered: z.string().optional(),
  is_final: z.boolean().default(false),
  hypotheses: z.array(hypothesisSchema).default([]),
  change_request: changeRequestSchema.optional(),
  gap_addendum: gapAddendumSchema.optional(),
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

// Export types
export type Hypothesis = z.infer<typeof hypothesisSchema>;
export type ChangeRequestInput = z.infer<typeof changeRequestSchema>;
export type GapAddendumInput = z.infer<typeof gapAddendumSchema>;
export type DiagnoseCallbackPayload = z.infer<typeof diagnoseCallbackPayloadSchema>;
