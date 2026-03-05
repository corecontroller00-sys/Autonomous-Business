import { z } from 'zod';

// ============================================================================
// Phase 3 RESEARCH — Zod validation schemas
// ============================================================================

export const credibilityBreakdownSchema = z.object({
  verifiable_outcomes: z.number().min(0).max(1),
  practitioner_indicators: z.number().min(0).max(1),
  cross_source_corroboration: z.number().min(0).max(1),
  recency: z.number().min(0).max(1),
  engagement_quality: z.number().min(0).max(1),
});

export const researchSourceSchema = z.object({
  url: z.string().url(),
  creator: z.string().optional(),
  platform: z.enum(['youtube', 'reddit', 'blog', 'forum', 'other']),
  relevant_excerpt: z.string().max(1000).optional(),
  credibility_score: z.number().min(0).max(1),
  credibility_breakdown: credibilityBreakdownSchema,
  gap_coverage: z.enum(['full', 'partial', 'tangential', 'none']),
});

export const sourceConflictSchema = z.object({
  source_a_index: z.number().int().min(0),
  source_b_index: z.number().int().min(0),
  description: z.string(),
  resolution: z.enum(['a_b_test', 'context_dependent', 'unresolved']),
});

export const researchDossierSchema = z.object({
  gap_id: z.string().uuid(),
  sources: z.array(researchSourceSchema),
  conflicts: z.array(sourceConflictSchema).default([]),
  synthesis_notes: z.string().max(2000).optional(),
  overall_coverage: z.enum(['full', 'partial', 'minimal', 'none']),
  time_spent_seconds: z.number().int().min(0).optional(),
});

export const researchCallbackPayloadSchema = z.object({
  submission_id: z.string().uuid(),
  dossiers: z.array(researchDossierSchema),
  metadata: z.object({
    extraction_duration_ms: z.number().optional(),
    model_version: z.string().optional(),
    input_tokens: z.number().optional(),
    output_tokens: z.number().optional(),
  }).optional(),
  error: z.boolean().optional(),
  error_message: z.string().optional(),
});

export type CredibilityBreakdown = z.infer<typeof credibilityBreakdownSchema>;
export type ResearchSource = z.infer<typeof researchSourceSchema>;
export type SourceConflict = z.infer<typeof sourceConflictSchema>;
export type ResearchDossier = z.infer<typeof researchDossierSchema>;
export type ResearchCallbackPayload = z.infer<typeof researchCallbackPayloadSchema>;
