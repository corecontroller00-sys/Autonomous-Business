import { describe, it, expect } from 'vitest';
import { monitorCallbackPayloadSchema } from '../monitor';

const VALID_UUID = 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11';

const validPayload = {
  execution_log_id: VALID_UUID,
  observation_window: {
    start: '2026-03-01T00:00:00Z',
    end: '2026-03-04T00:00:00Z',
    sufficient: true,
  },
  quantitative_metrics: [
    {
      metric_name: 'open_rate',
      value: 22.5,
      expected_value: 20,
      unit: 'percent' as const,
      sample_size: 100,
      statistically_significant: true,
    },
  ],
  qualitative_signals: [
    {
      source: 'email_reply' as const,
      content: 'This is exactly what I needed!',
      sentiment: 'positive' as const,
    },
  ],
  slow_burn_indicators: [
    {
      indicator_name: 'newsletter_subscribers',
      current_value: 150,
      previous_value: 100,
      trend: 'up' as const,
    },
  ],
  data_completeness: 'full' as const,
  classification: 'working' as const,
  metadata: {
    duration_ms: 5000,
    model_version: 'claude-sonnet-4-6',
    input_tokens: 8000,
    output_tokens: 2000,
  },
};

describe('monitorCallbackPayloadSchema', () => {
  it('accepts a valid payload', () => {
    const result = monitorCallbackPayloadSchema.safeParse(validPayload);
    expect(result.success).toBe(true);
  });

  it('accepts an error payload', () => {
    const result = monitorCallbackPayloadSchema.safeParse({
      execution_log_id: VALID_UUID,
      observation_window: {
        start: '2026-03-01T00:00:00Z',
        end: '2026-03-04T00:00:00Z',
        sufficient: false,
      },
      data_completeness: 'minimal',
      classification: 'not_enough_data',
      error: true,
      error_message: 'Failed to collect metrics from API',
    });
    expect(result.success).toBe(true);
  });

  it('accepts any string for metric unit', () => {
    const result = monitorCallbackPayloadSchema.safeParse({
      ...validPayload,
      quantitative_metrics: [
        {
          metric_name: 'open_rate',
          value: 22.5,
          unit: 'bananas',
          sample_size: 10,
        },
      ],
    });
    expect(result.success).toBe(true);
  });

  it('rejects invalid sentiment', () => {
    const result = monitorCallbackPayloadSchema.safeParse({
      ...validPayload,
      qualitative_signals: [
        {
          source: 'email_reply',
          content: 'Some feedback',
          sentiment: 'ecstatic',
        },
      ],
    });
    expect(result.success).toBe(false);
  });

  it('requires observation window', () => {
    const { observation_window: _ow, ...withoutWindow } = validPayload;
    const result = monitorCallbackPayloadSchema.safeParse(withoutWindow);
    expect(result.success).toBe(false);
  });

  it('requires classification', () => {
    const { classification: _c, ...withoutClassification } = validPayload;
    const result = monitorCallbackPayloadSchema.safeParse(withoutClassification);
    expect(result.success).toBe(false);
  });

  it('rejects invalid classification value', () => {
    const result = monitorCallbackPayloadSchema.safeParse({
      ...validPayload,
      classification: 'amazing',
    });
    expect(result.success).toBe(false);
  });

  it('defaults quantitative_metrics to empty array', () => {
    const result = monitorCallbackPayloadSchema.safeParse({
      execution_log_id: VALID_UUID,
      observation_window: validPayload.observation_window,
      data_completeness: 'minimal',
      classification: 'not_enough_data',
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.quantitative_metrics).toEqual([]);
      expect(result.data.qualitative_signals).toEqual([]);
      expect(result.data.slow_burn_indicators).toEqual([]);
    }
  });
});
