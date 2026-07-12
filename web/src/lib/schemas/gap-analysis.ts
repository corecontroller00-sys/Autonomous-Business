import { z } from 'zod';

// 3-bucket gap taxonomy (M3, ported from the Cowork gaps-and-gatekeeping
// register). Complements severity: severity prioritizes research, the
// taxonomy routes remediation.
export const gapTypeSchema = z.enum(['assumption', 'open_question', 'withheld']);
export const withheldTypeSchema = z.enum([
  'verbal_withhold',
  'visual_redaction',
  'undemonstrated_claim',
  'pointer_to_paid',
]);
export const gapImpactSchema = z.enum(['blocking', 'degraded', 'cosmetic']);
export const gapRecommendationSchema = z.enum([
  'seek_elsewhere',
  'treat_as_incomplete',
  'safe_to_skip',
]);

export const gapExtractionSchema = z
  .object({
    stage: z.string().min(1),
    description: z.string().min(1).max(500),
    severity: z.number().int().min(1).max(5),
    researchability: z.enum(['high', 'medium', 'low', 'experiment_only']),
    dependencies: z.array(z.number().int().min(0)).default([]),
    // 3-bucket taxonomy — tolerant defaults so older workflow payloads and
    // partial Claude output still parse.
    gap_type: gapTypeSchema.default('open_question'),
    withheld_types: z.array(withheldTypeSchema).optional(),
    impact: gapImpactSchema.optional(),
    recommendation: gapRecommendationSchema.optional(),
    evidence_quote: z.string().max(500).optional(),
    evidence_timestamp: z.string().max(50).optional(),
  })
  .transform((gap) => ({
    ...gap,
    // withheld_types only meaningful for withheld gaps (DB check enforces it)
    withheld_types: gap.gap_type === 'withheld' ? gap.withheld_types : undefined,
  }));

export const gapAnalysisResponseSchema = z.object({
  gaps: z.array(gapExtractionSchema),
  completeness_score: z.number().min(0).max(1),
  analysis_notes: z.string().optional(),
});

// Callback payload from n8n → POST /api/processes/[id]/analyze/callback
//
// Two shapes arrive here:
// - legacy per-phase workflow: results nested under `gap_analysis_result`
// - generic Claude Phase Runner: the parser spreads Claude's JSON at top
//   level, so `gaps`/`completeness_score`/`analysis_notes` are root keys.
// The preprocess normalizes the flat shape into `gap_analysis_result`.
const normalizeAnalyzePayload = (raw: unknown): unknown => {
  if (
    raw !== null &&
    typeof raw === 'object' &&
    !('gap_analysis_result' in raw) &&
    Array.isArray((raw as Record<string, unknown>).gaps)
  ) {
    const obj = raw as Record<string, unknown>;
    return {
      ...obj,
      gap_analysis_result: {
        gaps: obj.gaps,
        completeness_score: obj.completeness_score,
        analysis_notes: obj.analysis_notes,
      },
    };
  }
  return raw;
};

export const processAnalyzeCallbackPayloadSchema = z.preprocess(
  normalizeAnalyzePayload,
  z.object({
  process_id: z.string().uuid(),
  submission_id: z.string().uuid().optional(),
  gap_analysis_result: gapAnalysisResponseSchema.optional(),
  metadata: z
    .object({
      extraction_duration_ms: z.number().optional(),
      duration_ms: z.number().optional(),
      num_turns: z.number().optional(),
      total_cost_usd: z.number().optional(),
      model_version: z.string().optional(),
      input_tokens: z.number().optional(),
      output_tokens: z.number().optional(),
    })
    .optional(),
  error: z.boolean().optional(),
  error_message: z.string().optional(),
  }),
);

export type GapExtraction = z.infer<typeof gapExtractionSchema>;
export type GapAnalysisResponse = z.infer<typeof gapAnalysisResponseSchema>;
export type ProcessAnalyzeCallbackPayload = z.infer<typeof processAnalyzeCallbackPayloadSchema>;
