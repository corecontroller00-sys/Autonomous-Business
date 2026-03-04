import { describe, it, expect } from 'vitest';
import {
  gapExtractionSchema,
  gapAnalysisResponseSchema,
  analyzeCallbackPayloadSchema,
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

describe('analyzeCallbackPayloadSchema', () => {
  it('accepts a successful callback', () => {
    const result = analyzeCallbackPayloadSchema.safeParse({
      idea_model_id: 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11',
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
    const result = analyzeCallbackPayloadSchema.safeParse({
      idea_model_id: 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11',
      error: true,
      error_message: 'Claude CLI timed out after 120s',
    });
    expect(result.success).toBe(true);
  });

  it('rejects invalid UUID for idea_model_id', () => {
    const result = analyzeCallbackPayloadSchema.safeParse({
      idea_model_id: 'not-a-valid-uuid',
    });
    expect(result.success).toBe(false);
  });

  it('accepts callback with no metadata', () => {
    const result = analyzeCallbackPayloadSchema.safeParse({
      idea_model_id: 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11',
      gap_analysis_result: {
        gaps: [],
        completeness_score: 1.0,
      },
    });
    expect(result.success).toBe(true);
  });
});
