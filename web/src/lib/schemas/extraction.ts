import { z } from 'zod';

// ============================================================================
// Process-centric extraction schemas (v2)
// ============================================================================

export const processStepSchema = z.object({
  step_number: z.number().int().positive(),
  title: z.string(),
  instruction: z.string(),
  tips: z.array(z.string()).default([]),
  gotchas: z.array(z.string()).default([]),
  expected_duration: z.string().nullable().optional(),
  citation_timestamp_start: z.string().nullable().optional(),
  citation_timestamp_end: z.string().nullable().optional(),
  citation_quote: z.string().nullable().optional(),
  confidence: z.number().min(0).max(1).nullable().optional(),
});

export const techniqueSchema = z.object({
  name: z.string(),
  description: z.string(),
  implementation: z.string().nullable().optional(),
  when_to_use: z.string().nullable().optional(),
  when_not_to_use: z.string().nullable().optional(),
  citation_timestamp_start: z.string().nullable().optional(),
  citation_timestamp_end: z.string().nullable().optional(),
  citation_quote: z.string().nullable().optional(),
});

export const decisionFrameworkOptionSchema = z.object({
  option: z.string(),
  pros: z.array(z.string()).default([]),
  cons: z.array(z.string()).default([]),
  when_best: z.string().nullable().optional(),
});

export const decisionFrameworkSchema = z.object({
  name: z.string(),
  description: z.string(),
  options: z.array(decisionFrameworkOptionSchema),
  recommendation: z.string().nullable().optional(),
  citation_quote: z.string().nullable().optional(),
});

export const commonMistakeSchema = z.object({
  mistake: z.string(),
  consequence: z.string().nullable().optional(),
  fix: z.string().nullable().optional(),
  citation_quote: z.string().nullable().optional(),
});

export const processToolSchema = z.object({
  tool_name: z.string(),
  purpose: z.string().nullable().optional(),
  is_required: z.boolean().default(false),
  alternatives: z.array(z.string()).default([]),
});

export const processMetricSchema = z.object({
  metric_name: z.string(),
  value: z.string(),
  citation: z.string().nullable().optional(),
  verified: z.boolean().default(false),
});

export const processAssumptionSchema = z.object({
  statement: z.string(),
  risk_level: z.enum(['high', 'medium', 'low']),
  your_context: z.string().nullable().optional(),
});

export const stepCategoryEnum = z.enum([
  'infrastructure',
  'tooling',
  'market_research',
  'audience_building',
  'content_creation',
  'lead_generation',
  'outreach',
  'conversion',
  'pricing',
  'fulfillment',
  'distribution',
  'retention',
  'analytics',
  'operations',
  'other',
]);

export const processSchema = z.object({
  name: z.string(),
  category: stepCategoryEnum,
  goal: z.string(),
  depth_score: z.number().min(0).max(1),
  prerequisites: z.array(z.string()).default([]),
  expected_outcome: z.string().nullable().optional(),
  citation_timestamp_start: z.string().nullable().optional(),
  citation_timestamp_end: z.string().nullable().optional(),
  steps: z.array(processStepSchema).default([]),
  techniques: z.array(techniqueSchema).default([]),
  decision_frameworks: z.array(decisionFrameworkSchema).default([]),
  common_mistakes: z.array(commonMistakeSchema).default([]),
  tools: z.array(processToolSchema).default([]),
  metrics: z.array(processMetricSchema).default([]),
  assumptions: z.array(processAssumptionSchema).default([]),
});

export const sourceMetadataSchema = z.object({
  business_model_type: z.enum([
    'service',
    'ecommerce',
    'content_creator',
    'marketplace',
    'saas',
    'community',
    'devtool',
    'other',
  ]),
  classification_confidence: z.number().min(0).max(1),
  summary: z.string().transform((s) => s.slice(0, 500)),
  category_tags: z.array(z.string()).default([]),
  time_sensitivity: z.enum(['evergreen', 'trending', 'time_boxed', 'unknown']),
  market_window_deadline: z.string().nullable().optional(),
});

export const extractionResponseSchema = z.object({
  source_metadata: sourceMetadataSchema,
  processes: z.array(processSchema),
});

// Callback payload from n8n
export const callbackPayloadSchema = z.object({
  submission_id: z.string().uuid(),
  video_id: z.string().optional(),
  source_document_id: z.string().uuid().optional(),
  extraction_result: extractionResponseSchema.optional(),
  metadata: z
    .object({
      transcript_duration_ms: z.number().optional(),
      extraction_duration_ms: z.number().optional(),
      total_cost_usd: z.number().optional(),
    })
    .optional(),
  // Error case
  error: z.boolean().optional(),
  error_message: z.string().optional(),
});

// TypeScript types
export type ProcessStepExtraction = z.infer<typeof processStepSchema>;
export type TechniqueExtraction = z.infer<typeof techniqueSchema>;
export type DecisionFrameworkExtraction = z.infer<typeof decisionFrameworkSchema>;
export type CommonMistakeExtraction = z.infer<typeof commonMistakeSchema>;
export type ProcessToolExtraction = z.infer<typeof processToolSchema>;
export type ProcessMetricExtraction = z.infer<typeof processMetricSchema>;
export type ProcessAssumptionExtraction = z.infer<typeof processAssumptionSchema>;
export type ProcessExtraction = z.infer<typeof processSchema>;
export type SourceMetadata = z.infer<typeof sourceMetadataSchema>;
export type ExtractionResponse = z.infer<typeof extractionResponseSchema>;
export type CallbackPayload = z.infer<typeof callbackPayloadSchema>;
