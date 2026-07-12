import { describe, it, expect } from 'vitest';
import {
  gapExtractionSchema,
  gapAnalysisResponseSchema,
  processAnalyzeCallbackPayloadSchema,
} from '../gap-analysis';

describe('gapExtractionSchema', () => {
  const validGap = {
    stage: 'Market & Audience',
    description: 'No target customer defined.',
    severity: 5,
    researchability: 'high' as const,
    dependencies: [],
  };

  it('accepts a valid gap', () => {
    expect(gapExtractionSchema.safeParse(validGap).success).toBe(true);
  });

  it('rejects severity below 1', () => {
    expect(gapExtractionSchema.safeParse({ ...validGap, severity: 0 }).success).toBe(false);
  });

  it('rejects severity above 5', () => {
    expect(gapExtractionSchema.safeParse({ ...validGap, severity: 6 }).success).toBe(false);
  });

  it('rejects non-integer severity', () => {
    expect(gapExtractionSchema.safeParse({ ...validGap, severity: 3.5 }).success).toBe(false);
  });

  it('rejects description over 500 chars', () => {
    expect(
      gapExtractionSchema.safeParse({ ...validGap, description: 'x'.repeat(501) }).success,
    ).toBe(false);
  });

  it('accepts description at exactly 500 chars', () => {
    expect(
      gapExtractionSchema.safeParse({ ...validGap, description: 'x'.repeat(500) }).success,
    ).toBe(true);
  });

  it('rejects empty stage', () => {
    expect(gapExtractionSchema.safeParse({ ...validGap, stage: '' }).success).toBe(false);
  });

  it('rejects invalid researchability', () => {
    expect(
      gapExtractionSchema.safeParse({ ...validGap, researchability: 'very_high' }).success,
    ).toBe(false);
  });

  it('accepts all valid researchability values', () => {
    for (const r of ['high', 'medium', 'low', 'experiment_only']) {
      expect(
        gapExtractionSchema.safeParse({ ...validGap, researchability: r }).success,
      ).toBe(true);
    }
  });

  it('defaults dependencies to empty array', () => {
    const { dependencies, ...gapWithoutDeps } = validGap;
    const result = gapExtractionSchema.safeParse(gapWithoutDeps);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.dependencies).toEqual([]);
    }
  });
});

describe('gapAnalysisResponseSchema', () => {
  const validResponse = {
    gaps: [
      {
        stage: 'Market & Audience',
        description: 'No customer defined.',
        severity: 5,
        researchability: 'high' as const,
        dependencies: [],
      },
      {
        stage: 'Offer Design',
        description: 'Pricing not specified.',
        severity: 4,
        researchability: 'medium' as const,
        dependencies: [0],
      },
    ],
    completeness_score: 0.35,
    analysis_notes: 'Significant gaps in core stages.',
  };

  it('accepts a valid response', () => {
    expect(gapAnalysisResponseSchema.safeParse(validResponse).success).toBe(true);
  });

  it('rejects completeness_score below 0', () => {
    expect(
      gapAnalysisResponseSchema.safeParse({ ...validResponse, completeness_score: -0.1 }).success,
    ).toBe(false);
  });

  it('rejects completeness_score above 1', () => {
    expect(
      gapAnalysisResponseSchema.safeParse({ ...validResponse, completeness_score: 1.1 }).success,
    ).toBe(false);
  });

  it('accepts response without analysis_notes', () => {
    const { analysis_notes, ...noNotes } = validResponse;
    expect(gapAnalysisResponseSchema.safeParse(noNotes).success).toBe(true);
  });

  it('accepts empty gaps array', () => {
    expect(
      gapAnalysisResponseSchema.safeParse({
        gaps: [],
        completeness_score: 1.0,
      }).success,
    ).toBe(true);
  });
});

describe('processAnalyzeCallbackPayloadSchema', () => {
  it('accepts a successful callback', () => {
    const result = processAnalyzeCallbackPayloadSchema.safeParse({
      process_id: 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11',
      submission_id: 'b1eebc99-9c0b-4ef8-bb6d-6bb9bd380a22',
      gap_analysis_result: {
        gaps: [
          {
            stage: 'Traffic',
            description: 'No channel defined.',
            severity: 4,
            researchability: 'high',
            dependencies: [],
          },
        ],
        completeness_score: 0.5,
      },
      metadata: {
        extraction_duration_ms: 15000,
        model_version: 'claude-sonnet-4-20250514',
      },
    });
    expect(result.success).toBe(true);
  });

  it('accepts an error callback', () => {
    const result = processAnalyzeCallbackPayloadSchema.safeParse({
      process_id: 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11',
      error: true,
      error_message: 'Claude CLI timed out after 120s',
    });
    expect(result.success).toBe(true);
  });

  it('rejects invalid UUID for process_id', () => {
    const result = processAnalyzeCallbackPayloadSchema.safeParse({
      process_id: 'not-a-valid-uuid',
    });
    expect(result.success).toBe(false);
  });

  it('accepts callback with no metadata or submission_id', () => {
    const result = processAnalyzeCallbackPayloadSchema.safeParse({
      process_id: 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11',
      gap_analysis_result: {
        gaps: [],
        completeness_score: 1.0,
      },
    });
    expect(result.success).toBe(true);
  });
});

describe('gapExtractionSchema — 3-bucket taxonomy (M3)', () => {
  const base = {
    stage: 'customer_acquisition',
    description: 'Influencer budget split never disclosed',
    severity: 5,
    researchability: 'low',
  };

  it('defaults gap_type to open_question for legacy payloads', () => {
    const result = gapExtractionSchema.safeParse(base);
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.gap_type).toBe('open_question');
  });

  it('accepts a full withheld gap with evidence', () => {
    const result = gapExtractionSchema.safeParse({
      ...base,
      gap_type: 'withheld',
      withheld_types: ['verbal_withhold', 'undemonstrated_claim'],
      impact: 'blocking',
      recommendation: 'seek_elsewhere',
      evidence_quote: 'our special sauce... a far majority of our spending',
      evidence_timestamp: '07:42',
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.withheld_types).toEqual([
        'verbal_withhold',
        'undemonstrated_claim',
      ]);
    }
  });

  it('strips withheld_types when gap_type is not withheld (DB check constraint)', () => {
    const result = gapExtractionSchema.safeParse({
      ...base,
      gap_type: 'assumption',
      withheld_types: ['pointer_to_paid'],
    });
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.withheld_types).toBeUndefined();
  });

  it('rejects an unknown withheld type', () => {
    const result = gapExtractionSchema.safeParse({
      ...base,
      gap_type: 'withheld',
      withheld_types: ['telepathic_withhold'],
    });
    expect(result.success).toBe(false);
  });
});

describe('processAnalyzeCallbackPayloadSchema — flat runner shape (M-cutover fix)', () => {
  it('normalizes top-level gaps into gap_analysis_result', () => {
    const result = processAnalyzeCallbackPayloadSchema.safeParse({
      process_id: 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11',
      submission_id: 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a22',
      gaps: [
        {
          stage: 'validation',
          description: 'No pricing benchmark given',
          severity: 3,
          researchability: 'high',
        },
      ],
      completeness_score: 0.4,
      analysis_notes: 'flat shape from generic runner',
      metadata: { duration_ms: 61234, num_turns: 3, total_cost_usd: 0.08 },
      run_id: 'analyze_x_123',
      phase: 'analyze',
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.gap_analysis_result?.gaps).toHaveLength(1);
      expect(result.data.gap_analysis_result?.completeness_score).toBe(0.4);
      expect(result.data.metadata?.total_cost_usd).toBe(0.08);
    }
  });

  it('still accepts the legacy nested shape', () => {
    const result = processAnalyzeCallbackPayloadSchema.safeParse({
      process_id: 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11',
      gap_analysis_result: { gaps: [], completeness_score: 1.0 },
    });
    expect(result.success).toBe(true);
  });
});
