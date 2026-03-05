import { z } from 'zod';

// ============================================================================
// Phase 06 MONITOR — Zod schemas
// ============================================================================

export const performanceMetricSchema = z.object({
  metric_name: z.string().min(1),
  value: z.number(),
  expected_value: z.number().optional(),
  unit: z.enum(['percent', 'count', 'usd', 'ratio']),
  sample_size: z.number().int().min(0).default(0),
  statistically_significant: z.boolean().default(false),
});

export const qualitativeSignalSchema = z.object({
  source: z.enum(['email_reply', 'comment', 'dm', 'survey', 'other']),
  content: z.string().min(1),
  sentiment: z.enum(['positive', 'neutral', 'negative']),
  objection_type: z.string().optional(),
});

export const slowBurnIndicatorSchema = z.object({
  indicator_name: z.string().min(1),
  current_value: z.number(),
  previous_value: z.number().optional(),
  trend: z.enum(['up', 'flat', 'down', 'insufficient_data']),
});

export const observationWindowSchema = z.object({
  start: z.string(), // ISO datetime
  end: z.string(),
  sufficient: z.boolean(),
});

export const monitorCallbackPayloadSchema = z.object({
  execution_log_id: z.string().uuid(),
  observation_window: observationWindowSchema,
  quantitative_metrics: z.array(performanceMetricSchema).default([]),
  qualitative_signals: z.array(qualitativeSignalSchema).default([]),
  slow_burn_indicators: z.array(slowBurnIndicatorSchema).default([]),
  data_completeness: z.enum(['full', 'partial', 'minimal']),
  classification: z.enum(['not_enough_data', 'not_working', 'ambiguous', 'working']),
  metadata: z
    .object({
      duration_ms: z.number().optional(),
      model_version: z.string().optional(),
      input_tokens: z.number().optional(),
      output_tokens: z.number().optional(),
    })
    .optional(),
  error: z.boolean().optional(),
  error_message: z.string().optional(),
});

// Export types
export type PerformanceMetricInput = z.infer<typeof performanceMetricSchema>;
export type QualitativeSignalInput = z.infer<typeof qualitativeSignalSchema>;
export type SlowBurnIndicatorInput = z.infer<typeof slowBurnIndicatorSchema>;
export type MonitorCallbackPayload = z.infer<typeof monitorCallbackPayloadSchema>;
