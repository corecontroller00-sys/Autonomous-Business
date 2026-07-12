import { describe, it, expect } from 'vitest';
import { extractionResponseSchema, callbackPayloadSchema } from '../extraction';

const validProcess = {
  name: 'Freelance Copywriting Setup',
  category: 'content_creation' as const,
  goal: 'Build a freelance copywriting business targeting e-commerce brands.',
  depth_score: 0.85,
  prerequisites: ['Writing skills', 'Notion account'],
  expected_outcome: 'Landing first paying client within 30 days',
  citation_timestamp_start: '00:30',
  citation_timestamp_end: '15:00',
  steps: [
    {
      step_number: 1,
      title: 'Build portfolio',
      instruction: 'Create 3 spec pieces targeting e-commerce brands. Use Notion to organize them.',
      tips: ['Start with product descriptions'],
      gotchas: ['Avoid overpolishing — ship fast'],
      expected_duration: '1 week',
      citation_timestamp_start: '01:23',
      citation_timestamp_end: '01:45',
      citation_quote: 'Start by creating three portfolio pieces even if they are unpaid',
      confidence: 0.9,
    },
  ],
  techniques: [],
  decision_frameworks: [],
  common_mistakes: [
    {
      mistake: 'Spending months perfecting a portfolio',
      consequence: 'Delayed income',
      fix: 'Ship 3 pieces in a week',
      citation_quote: 'Don\'t overthink it',
    },
  ],
  tools: [
    { tool_name: 'Notion', purpose: 'Portfolio organization', is_required: false, alternatives: ['Google Docs'] },
  ],
  metrics: [
    { metric_name: 'monthly_revenue', value: '$5,000/month', citation: 'I was making five grand within 90 days', verified: false },
  ],
  assumptions: [
    { statement: 'Clients will pay without a portfolio', risk_level: 'high' as const, your_context: 'You may need low-rate starter projects first' },
  ],
};

const validSourceMetadata = {
  business_model_type: 'service' as const,
  classification_confidence: 0.85,
  summary: 'A freelance copywriting service targeting e-commerce brands.',
  category_tags: ['freelancing', 'copywriting', 'service-business'],
  time_sensitivity: 'evergreen' as const,
  market_window_deadline: null,
};

describe('extractionResponseSchema', () => {
  it('accepts a valid single-process extraction', () => {
    const result = extractionResponseSchema.safeParse({
      source_metadata: validSourceMetadata,
      processes: [validProcess],
    });
    expect(result.success).toBe(true);
  });

  it('accepts multiple processes', () => {
    const result = extractionResponseSchema.safeParse({
      source_metadata: validSourceMetadata,
      processes: [validProcess, { ...validProcess, name: 'Client Outreach', category: 'outreach', depth_score: 0.3 }],
    });
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.processes).toHaveLength(2);
  });

  it('accepts empty processes array', () => {
    const result = extractionResponseSchema.safeParse({
      source_metadata: validSourceMetadata,
      processes: [],
    });
    expect(result.success).toBe(true);
  });

  it('rejects invalid business_model_type', () => {
    const result = extractionResponseSchema.safeParse({
      source_metadata: { ...validSourceMetadata, business_model_type: 'ponzi_scheme' },
      processes: [validProcess],
    });
    expect(result.success).toBe(false);
  });

  it('rejects depth_score > 1', () => {
    const result = extractionResponseSchema.safeParse({
      source_metadata: validSourceMetadata,
      processes: [{ ...validProcess, depth_score: 1.5 }],
    });
    expect(result.success).toBe(false);
  });

  it('truncates summary longer than 500 chars', () => {
    const result = extractionResponseSchema.safeParse({
      source_metadata: { ...validSourceMetadata, summary: 'x'.repeat(501) },
      processes: [validProcess],
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.source_metadata.summary).toHaveLength(500);
    }
  });

  it('rejects invalid risk_level in assumptions', () => {
    const result = extractionResponseSchema.safeParse({
      source_metadata: validSourceMetadata,
      processes: [
        {
          ...validProcess,
          assumptions: [{ statement: 'test', risk_level: 'extreme', your_context: '' }],
        },
      ],
    });
    expect(result.success).toBe(false);
  });

  it('rejects invalid category', () => {
    const result = extractionResponseSchema.safeParse({
      source_metadata: validSourceMetadata,
      processes: [{ ...validProcess, category: 'not_a_category' }],
    });
    expect(result.success).toBe(false);
  });
});

describe('callbackPayloadSchema', () => {
  const VALID_UUID = 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11';

  it('accepts a success payload', () => {
    const result = callbackPayloadSchema.safeParse({
      submission_id: VALID_UUID,
      video_id: 'abc123',
      extraction_result: {
        source_metadata: validSourceMetadata,
        processes: [validProcess],
      },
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
      extraction_result: {
        source_metadata: validSourceMetadata,
        processes: [],
      },
    });
    expect(result.success).toBe(false);
  });
});
