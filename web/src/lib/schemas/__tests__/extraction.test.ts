import { describe, it, expect } from 'vitest';
import { extractionResponseSchema, callbackPayloadSchema } from '../extraction';

const validIdeaModel = {
  business_model_type: 'service',
  classification_confidence: 0.85,
  summary: 'A freelance copywriting service targeting e-commerce brands.',
  claimed_process: [
    {
      step_number: 1,
      description: 'Build a portfolio with 3 spec pieces',
      category: 'content_creation',
      citation_timestamp_start: '01:23',
      citation_timestamp_end: '01:45',
      citation_quote: 'Start by creating three portfolio pieces even if they are unpaid',
      confidence: 0.9,
    },
  ],
  claimed_metrics: [
    {
      metric_name: 'monthly_revenue',
      value: '$5,000/month',
      citation: 'I was making five grand within 90 days',
      verified: false,
    },
  ],
  tools_mentioned: ['Notion', 'Canva'],
  assumptions: [
    {
      statement: 'Clients will pay without a portfolio',
      risk_level: 'high',
      your_context: 'You may need low-rate starter projects first',
    },
  ],
  category_tags: ['freelancing', 'copywriting', 'service-business'],
  time_sensitivity: 'evergreen',
  market_window_deadline: null,
};

describe('extractionResponseSchema', () => {
  it('accepts a valid single-idea extraction', () => {
    const result = extractionResponseSchema.safeParse({
      idea_models: [validIdeaModel],
    });
    expect(result.success).toBe(true);
  });

  it('accepts multiple idea models', () => {
    const result = extractionResponseSchema.safeParse({
      idea_models: [validIdeaModel, { ...validIdeaModel, business_model_type: 'saas' }],
    });
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.idea_models).toHaveLength(2);
  });

  it('accepts empty idea_models array', () => {
    const result = extractionResponseSchema.safeParse({ idea_models: [] });
    expect(result.success).toBe(true);
  });

  it('rejects invalid business_model_type', () => {
    const result = extractionResponseSchema.safeParse({
      idea_models: [{ ...validIdeaModel, business_model_type: 'ponzi_scheme' }],
    });
    expect(result.success).toBe(false);
  });

  it('rejects classification_confidence > 1', () => {
    const result = extractionResponseSchema.safeParse({
      idea_models: [{ ...validIdeaModel, classification_confidence: 1.5 }],
    });
    expect(result.success).toBe(false);
  });

  it('truncates summary longer than 500 chars', () => {
    const result = extractionResponseSchema.safeParse({
      idea_models: [{ ...validIdeaModel, summary: 'x'.repeat(501) }],
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.idea_models[0].summary).toHaveLength(500);
    }
  });

  it('rejects invalid risk_level in assumptions', () => {
    const result = extractionResponseSchema.safeParse({
      idea_models: [
        {
          ...validIdeaModel,
          assumptions: [{ ...validIdeaModel.assumptions[0], risk_level: 'extreme' }],
        },
      ],
    });
    expect(result.success).toBe(false);
  });
});

describe('callbackPayloadSchema', () => {
  // Valid RFC 4122 UUIDs (version nibble 1-8, variant nibble 8-b)
  const VALID_UUID = 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11';

  it('accepts a success payload', () => {
    const result = callbackPayloadSchema.safeParse({
      submission_id: VALID_UUID,
      video_id: 'abc123',
      extraction_result: { idea_models: [validIdeaModel] },
      metadata: { extraction_duration_ms: 12000 },
    });
    expect(result.success).toBe(true);
  });

  it('accepts an error payload', () => {
    const result = callbackPayloadSchema.safeParse({
      submission_id: VALID_UUID,
      error: true,
      error_message: 'yt-dlp failed: video unavailable',
    });
    expect(result.success).toBe(true);
  });

  it('rejects invalid submission_id (not UUID)', () => {
    const result = callbackPayloadSchema.safeParse({
      submission_id: 'not-a-uuid',
      extraction_result: { idea_models: [] },
    });
    expect(result.success).toBe(false);
  });
});
