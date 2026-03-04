import { z } from 'zod';

export const claimedProcessStepSchema = z.object({
  step_number: z.number().int().positive(),
  description: z.string(),
  category: z.enum([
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
  ]),
  citation_timestamp_start: z.string().nullable(),
  citation_timestamp_end: z.string().nullable(),
  citation_quote: z.string().transform(s => s.slice(0, 300)),
  confidence: z.number().min(0).max(1),
});

export const claimedMetricSchema = z.object({
  metric_name: z.string(),
  value: z.string(),
  citation: z.string(),
  verified: z.boolean().default(false),
});

export const assumptionSchema = z.object({
  statement: z.string(),
  risk_level: z.enum(['high', 'medium', 'low']),
  your_context: z.string(),
});

export const ideaModelSchema = z.object({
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
  summary: z.string().transform(s => s.slice(0, 500)),
  claimed_process: z.array(claimedProcessStepSchema),
  claimed_metrics: z.array(claimedMetricSchema),
  tools_mentioned: z.array(z.string()),
  assumptions: z.array(assumptionSchema),
  category_tags: z.array(z.string()),
  time_sensitivity: z.enum(['evergreen', 'trending', 'time_boxed', 'unknown']),
  market_window_deadline: z.string().nullable(),
});

export const extractionResponseSchema = z.object({
  idea_models: z.array(ideaModelSchema),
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
    })
    .optional(),
  // Error case
  error: z.boolean().optional(),
  error_message: z.string().optional(),
});

export type ClaimedProcessStep = z.infer<typeof claimedProcessStepSchema>;
export type ClaimedMetric = z.infer<typeof claimedMetricSchema>;
export type Assumption = z.infer<typeof assumptionSchema>;
export type IdeaModelExtraction = z.infer<typeof ideaModelSchema>;
export type ExtractionResponse = z.infer<typeof extractionResponseSchema>;
export type CallbackPayload = z.infer<typeof callbackPayloadSchema>;
