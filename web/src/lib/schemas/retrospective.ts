import { z } from 'zod';

// ============================================================================
// Weekly RETROSPECTIVE — Zod callback schemas
// (payload shape defined in prompts/09-retrospective.md)
// ============================================================================

export const retrospectiveSuggestionSchema = z.object({
  priority: z.number().int().min(1).max(5),
  area: z.string().min(1),
  observation: z.string().min(1),
  suggestion: z.string().min(1),
  // Relaxed: Claude occasionally omits evidence on low-priority items.
  evidence: z.string().optional(),
});

export const retrospectiveCallbackPayloadSchema = z.object({
  // Optional so error payloads (error: true, no analysis) still validate.
  summary: z.string().optional(),
  suggestions: z.array(retrospectiveSuggestionSchema).default([]),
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

export type RetrospectiveSuggestion = z.infer<typeof retrospectiveSuggestionSchema>;
export type RetrospectiveCallbackPayload = z.infer<
  typeof retrospectiveCallbackPayloadSchema
>;
