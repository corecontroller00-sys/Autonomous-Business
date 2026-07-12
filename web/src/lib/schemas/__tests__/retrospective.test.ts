import { describe, it, expect } from 'vitest';
import {
  retrospectiveCallbackPayloadSchema,
  retrospectiveSuggestionSchema,
} from '../retrospective';

describe('retrospectiveSuggestionSchema', () => {
  const valid = {
    priority: 1,
    area: 'costs',
    observation: 'Costs doubled week over week',
    suggestion: 'Cap research turns at 30',
    evidence: '$4.20/day → $9.80/day',
  };

  it('accepts a complete suggestion', () => {
    expect(retrospectiveSuggestionSchema.parse(valid)).toEqual(valid);
  });

  it('allows evidence to be omitted', () => {
    const { evidence: _evidence, ...rest } = valid;
    expect(retrospectiveSuggestionSchema.safeParse(rest).success).toBe(true);
  });

  it('rejects priorities outside 1-5 and non-integers', () => {
    expect(retrospectiveSuggestionSchema.safeParse({ ...valid, priority: 0 }).success).toBe(false);
    expect(retrospectiveSuggestionSchema.safeParse({ ...valid, priority: 6 }).success).toBe(false);
    expect(retrospectiveSuggestionSchema.safeParse({ ...valid, priority: 2.5 }).success).toBe(false);
  });

  it('rejects empty required strings', () => {
    expect(retrospectiveSuggestionSchema.safeParse({ ...valid, area: '' }).success).toBe(false);
    expect(retrospectiveSuggestionSchema.safeParse({ ...valid, suggestion: '' }).success).toBe(false);
  });
});

describe('retrospectiveCallbackPayloadSchema', () => {
  it('accepts a full success payload', () => {
    const parsed = retrospectiveCallbackPayloadSchema.parse({
      summary: 'Pipeline healthy overall; costs trending up.',
      suggestions: [
        {
          priority: 2,
          area: 'gates',
          observation: 'Median gate latency rose to 30h',
          suggestion: 'Enable semi autonomy for revision_approval',
          evidence: 'gateStats.medianResponseLatencySeconds 108000',
        },
      ],
      metadata: {
        duration_ms: 12000,
        total_cost_usd: 0.08,
        model_version: 'claude-sonnet-4-6',
        input_tokens: 9000,
        output_tokens: 900,
      },
    });
    expect(parsed.suggestions).toHaveLength(1);
    expect(parsed.metadata?.total_cost_usd).toBe(0.08);
  });

  it('defaults suggestions to an empty array', () => {
    const parsed = retrospectiveCallbackPayloadSchema.parse({
      summary: 'Quiet week.',
    });
    expect(parsed.suggestions).toEqual([]);
  });

  it('accepts an error payload without summary', () => {
    const parsed = retrospectiveCallbackPayloadSchema.parse({
      error: true,
      error_message: 'Claude CLI timed out',
    });
    expect(parsed.error).toBe(true);
    expect(parsed.summary).toBeUndefined();
  });

  it('rejects malformed suggestions', () => {
    const result = retrospectiveCallbackPayloadSchema.safeParse({
      summary: 'x',
      suggestions: [{ priority: 'high', area: 'costs' }],
    });
    expect(result.success).toBe(false);
  });
});
