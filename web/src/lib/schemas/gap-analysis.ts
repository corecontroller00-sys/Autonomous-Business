import { z } from 'zod';

export const gapExtractionSchema = z.object({
  stage: z.string().min(1),
  description: z.string().min(1).max(500),
  severity: z.number().int().min(1).max(5),
  researchability: z.enum(['high', 'medium', 'low', 'experiment_only']),
  dependencies: z.array(z.number().int().min(0)).default([]),
});

export const gapAnalysisResponseSchema = z.object({
  gaps: z.array(gapExtractionSchema),
  completeness_score: z.number().min(0).max(1),
  analysis_notes: z.string().optional(),
});

// Callback payload from n8n → POST /api/idea-models/[id]/analyze/callback
export const analyzeCallbackPayloadSchema = z.object({
  idea_model_id: z.string().uuid(),
  gap_analysis_result: gapAnalysisResponseSchema.optional(),
  metadata: z
    .object({
      extraction_duration_ms: z.number().optional(),
      model_version: z.string().optional(),
      input_tokens: z.number().optional(),
      output_tokens: z.number().optional(),
    })
    .optional(),
  // Error case
  error: z.boolean().optional(),
  error_message: z.string().optional(),
});

export type GapExtraction = z.infer<typeof gapExtractionSchema>;
export type GapAnalysisResponse = z.infer<typeof gapAnalysisResponseSchema>;
export type AnalyzeCallbackPayload = z.infer<typeof analyzeCallbackPayloadSchema>;
