import { z } from 'zod';

// ============================================================================
// Phase 4 SYNTHESIZE — Zod validation schemas
// ============================================================================

export const playbookStepSchema = z.object({
  step_number: z.number().int().min(1),
  action: z.string().min(1),
  tools_required: z.array(z.string()).default([]),
  automation_tier: z.enum(['full', 'semi', 'manual']),
  success_criteria: z.string().optional(),
  estimated_cost_usd: z.number().min(0).default(0),
  estimated_hours: z.number().min(0).optional(),
  fallback: z.string().optional(),
  dependencies: z.array(z.number().int()).default([]), // step_numbers this depends on
  data_handling: z.enum(['none', 'public_only', 'pii_involved']).default('none'),
  // M6 provenance: where this step came from. FULLY tolerant — provenance is
  // auxiliary metadata, and a malformed origin (non-UUID library id, unknown
  // type, non-object) must never invalidate the whole playbook. Invalid
  // pieces degrade to undefined/null via .catch; the callback additionally
  // validates library ids against the accepted-match set.
  origin: z
    .object({
      type: z
        .enum(['source_video', 'library', 'research', 'synthesized'])
        .optional()
        .catch(undefined),
      library_process_id: z.string().uuid().nullable().optional().catch(null),
    })
    .optional()
    .catch(undefined),
});

export const mvtSchema = z.object({
  core_assumption: z.string().min(1),
  test_type: z.string().min(1),
  success_threshold: z.string().min(1),
  failure_threshold: z.string().min(1),
  ambiguous_zone: z.string().optional(),
  estimated_cost_usd: z.number().min(0),
  estimated_hours: z.number().min(0),
  mvt_score: z.number().min(0),
  step_numbers: z.array(z.number().int().min(1)), // which playbook steps form the MVT
});

export const abandonCriteriaSchema = z.object({
  max_iterations: z.number().int().min(1).default(5),
  max_total_spend_usd: z.number().min(0),
  max_wall_clock_days: z.number().int().min(1).default(30),
  zero_signal_after_mvt: z.boolean().default(true),
  declining_trend_iterations: z.number().int().min(2).default(3),
  core_assumption_miss_multiplier: z.number().min(1).default(3),
});

export const playbookSchema = z.object({
  steps: z.array(playbookStepSchema).min(1),
  mvt: mvtSchema,
  budget_cap_usd: z.number().min(0),
  time_budget_days: z.number().int().min(1),
  abandon_criteria: abandonCriteriaSchema,
  change_summary: z.string().optional(), // required for version > 1
});

export const experimentSchema = z.object({
  test_variable: z.string().min(1),
  hypothesis: z.string().optional(),
  variants: z.array(z.object({
    variant_label: z.string().min(1),
    variant_diff: z.string().min(1),
    playbook: playbookSchema,
  })).min(2),
});

export const synthesizeCallbackPayloadSchema = z.object({
  submission_id: z.string().uuid(),
  playbook: playbookSchema.optional(), // single playbook (no experiment)
  experiment: experimentSchema.optional(), // A/B test with multiple variants
  metadata: z.object({
    extraction_duration_ms: z.number().optional(),
    total_cost_usd: z.number().optional(),
    model_version: z.string().optional(),
    input_tokens: z.number().optional(),
    output_tokens: z.number().optional(),
  }).optional(),
  error: z.boolean().optional(),
  error_message: z.string().optional(),
}).refine(
  (data) => data.error || data.playbook || data.experiment,
  { message: 'Either playbook, experiment, or error must be provided' },
);

// Export types
export type PlaybookStep = z.infer<typeof playbookStepSchema>;
export type MVT = z.infer<typeof mvtSchema>;
export type AbandonCriteria = z.infer<typeof abandonCriteriaSchema>;
export type Playbook = z.infer<typeof playbookSchema>;
export type Experiment = z.infer<typeof experimentSchema>;
export type SynthesizeCallbackPayload = z.infer<typeof synthesizeCallbackPayloadSchema>;
