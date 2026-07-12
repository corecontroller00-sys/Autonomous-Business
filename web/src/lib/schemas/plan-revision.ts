import { z } from 'zod';

export const stepAssessmentSchema = z.object({
  step_number: z.number().int().min(1),
  original_tier: z.enum(['full', 'semi', 'manual']),
  assessed_tier: z.enum(['full', 'semi', 'manual']),
  // Tolerant auxiliary fields: manual steps legitimately carry null configs,
  // and the model sometimes emits strings here. A malformed config must not
  // discard the whole revision assessment (this happened live).
  matched_tool: z.string().nullable().catch(null),
  credential_available: z.boolean().catch(false),
  status: z.enum(['ready', 'needs_setup', 'manual']).catch('manual'),
  n8n_node_config: z
    .record(z.string(), z.unknown())
    .nullable()
    .optional()
    .catch(null),
  reason: z.string().optional().catch(undefined),
});

export const planRevisionCallbackPayloadSchema = z.object({
  submission_id: z.string().uuid(),
  playbook_id: z.string().uuid(),
  workflow_json: z.record(z.string(), z.unknown()).optional(),
  automation_assessment: z.array(stepAssessmentSchema).optional(),
  estimated_cost_usd: z.number().min(0).optional(),
  steps_automatable: z.number().int().min(0).optional(),
  steps_manual: z.number().int().min(0).optional(),
  steps_needs_setup: z.number().int().min(0).optional(),
  change_summary: z.string().optional(),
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

export type StepAssessmentInput = z.infer<typeof stepAssessmentSchema>;
export type PlanRevisionCallbackPayload = z.infer<typeof planRevisionCallbackPayloadSchema>;
