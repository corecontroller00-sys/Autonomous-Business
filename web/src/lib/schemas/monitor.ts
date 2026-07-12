import { z } from 'zod';

// ============================================================================
// Phase 06 MONITOR — Zod schemas
// ============================================================================

// Helper: accept number or null, coerce null → 0
const nullableNum = z.number().nullable().transform((v) => v ?? 0);
// Helper: accept number, null, or undefined — keep null/undefined as-is
const optionalNullableNum = z.number().nullable().optional();

export const performanceMetricSchema = z.object({
  metric_name: z.string().min(1),
  value: nullableNum,
  expected_value: optionalNullableNum,
  unit: z.string().default('count'), // relaxed: Claude may produce varied unit names
  sample_size: z.number().int().min(0).nullable().transform((v) => v ?? 0),
  statistically_significant: z.boolean().default(false),
});

export const qualitativeSignalSchema = z.object({
  source: z.string().default('other'), // relaxed: Claude may produce varied source names
  content: z.string().min(1),
  sentiment: z.enum(['positive', 'neutral', 'negative']),
  objection_type: z.string().optional(),
});

export const slowBurnIndicatorSchema = z.object({
  indicator_name: z.string().min(1),
  current_value: nullableNum,
  previous_value: optionalNullableNum,
  trend: z.enum(['up', 'flat', 'down', 'insufficient_data']),
});

export const observationWindowSchema = z.object({
  start: z.string(), // ISO datetime
  end: z.string(),
  sufficient: z.boolean(),
});

export const monitorCallbackPayloadSchema = z.object({
  execution_log_id: z.string().uuid(),
  // n8n phase run id — idempotency key for re-delivered callbacks
  run_id: z.string().optional(),
  observation_window: observationWindowSchema,
  quantitative_metrics: z.array(performanceMetricSchema).default([]),
  qualitative_signals: z.array(qualitativeSignalSchema).default([]),
  slow_burn_indicators: z.array(slowBurnIndicatorSchema).default([]),
  data_completeness: z.enum(['full', 'partial', 'minimal']),
  classification: z.enum(['not_enough_data', 'not_working', 'ambiguous', 'working']),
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
export type PerformanceMetricInput = z.infer<typeof performanceMetricSchema>;
export type QualitativeSignalInput = z.infer<typeof qualitativeSignalSchema>;
export type SlowBurnIndicatorInput = z.infer<typeof slowBurnIndicatorSchema>;
export type MonitorCallbackPayload = z.infer<typeof monitorCallbackPayloadSchema>;
