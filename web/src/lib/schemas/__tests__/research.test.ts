import { describe, it, expect } from 'vitest';
import { researchCallbackPayloadSchema } from '../research';

const validCredibilityBreakdown = {
  verifiable_outcomes: 0.8,
  practitioner_indicators: 0.7,
  cross_source_corroboration: 0.6,
  recency: 0.9,
  engagement_quality: 0.75,
};

const validSource = {
  url: 'https://example.com/article',
  creator: 'John Doe',
  platform: 'blog' as const,
  relevant_excerpt: 'Key finding about market validation.',
  credibility_score: 0.85,
  credibility_breakdown: validCredibilityBreakdown,
  gap_coverage: 'full' as const,
};

const validDossier = {
  gap_id: '550e8400-e29b-41d4-a716-446655440000',
  sources: [validSource],
  conflicts: [],
  synthesis_notes: 'Multiple sources confirm the approach.',
  overall_coverage: 'full' as const,
  time_spent_seconds: 120,
};

const validPayload = {
  submission_id: 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11',
  dossiers: [validDossier],
  metadata: {
    extraction_duration_ms: 4500,
    model_version: 'claude-sonnet-4-6',
    input_tokens: 12000,
    output_tokens: 8000,
  },
};

describe('researchCallbackPayloadSchema', () => {
  it('accepts a valid complete callback payload', () => {
    const result = researchCallbackPayloadSchema.safeParse(validPayload);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.dossiers).toHaveLength(1);
      expect(result.data.dossiers[0].sources).toHaveLength(1);
      expect(result.data.dossiers[0].sources[0].credibility_breakdown.verifiable_outcomes).toBe(0.8);
    }
  });

  it('rejects missing submission_id', () => {
    const { submission_id, ...rest } = validPayload;
    const result = researchCallbackPayloadSchema.safeParse(rest);
    expect(result.success).toBe(false);
  });

  it('drops a source with credibility score out of range (>1)', () => {
    const payload = {
      ...validPayload,
      dossiers: [
        {
          ...validDossier,
          sources: [
            {
              ...validSource,
              credibility_score: 1.5,
            },
          ],
        },
      ],
    };
    const result = researchCallbackPayloadSchema.safeParse(payload);
    // Lenient collections (M-cutover fix): the malformed source is shed,
    // the payload survives — one bad item must not lose the research run.
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.dossiers[0].sources).toHaveLength(0);
  });

  it('drops a source with an invalid platform value', () => {
    const payload = {
      ...validPayload,
      dossiers: [
        {
          ...validDossier,
          sources: [
            {
              ...validSource,
              platform: 'twitter',
            },
          ],
        },
      ],
    };
    const result = researchCallbackPayloadSchema.safeParse(payload);
    // Lenient collections (M-cutover fix): the malformed source is shed,
    // the payload survives — one bad item must not lose the research run.
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.dossiers[0].sources).toHaveLength(0);
  });

  it('drops a source whose excerpt exceeds 1000 chars', () => {
    const payload = {
      ...validPayload,
      dossiers: [
        {
          ...validDossier,
          sources: [
            {
              ...validSource,
              relevant_excerpt: 'x'.repeat(1001),
            },
          ],
        },
      ],
    };
    const result = researchCallbackPayloadSchema.safeParse(payload);
    // Lenient collections (M-cutover fix): the malformed source is shed,
    // the payload survives — one bad item must not lose the research run.
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.dossiers[0].sources).toHaveLength(0);
  });

  it('accepts a valid minimal error payload', () => {
    const errorPayload = {
      submission_id: 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11',
      dossiers: [],
      error: true,
      error_message: 'Research timed out after 300s',
    };
    const result = researchCallbackPayloadSchema.safeParse(errorPayload);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.error).toBe(true);
      expect(result.data.error_message).toBe('Research timed out after 300s');
    }
  });

  it('accepts an empty dossiers array', () => {
    const payload = {
      submission_id: 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11',
      dossiers: [],
    };
    const result = researchCallbackPayloadSchema.safeParse(payload);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.dossiers).toHaveLength(0);
    }
  });

  it('accepts multiple dossiers with conflicts', () => {
    const secondSource = {
      ...validSource,
      url: 'https://reddit.com/r/startups/post',
      platform: 'reddit' as const,
      credibility_score: 0.6,
      gap_coverage: 'partial' as const,
    };

    const dossierWithConflicts = {
      gap_id: '660e8400-e29b-41d4-a716-446655440001',
      sources: [validSource, secondSource],
      conflicts: [
        {
          source_a_index: 0,
          source_b_index: 1,
          description: 'Source A recommends paid ads; Source B says organic only.',
          resolution: 'a_b_test' as const,
        },
      ],
      overall_coverage: 'partial' as const,
    };

    const payload = {
      ...validPayload,
      dossiers: [validDossier, dossierWithConflicts],
    };

    const result = researchCallbackPayloadSchema.safeParse(payload);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.dossiers).toHaveLength(2);
      expect(result.data.dossiers[1].conflicts).toHaveLength(1);
      expect(result.data.dossiers[1].conflicts[0].resolution).toBe('a_b_test');
    }
  });
});

describe('lenient collections (research run must survive malformed sub-items)', () => {
  const baseSource = {
    url: 'https://example.com/a',
    platform: 'blog',
    credibility_score: 0.8,
    credibility_breakdown: {
      verifiable_outcomes: 0.5,
      practitioner_indicators: 0.5,
      cross_source_corroboration: 0.5,
      recency: 0.5,
      engagement_quality: 0.5,
    },
    gap_coverage: 'partial',
  };

  it('drops a string conflict (the exact live failure) but keeps the dossier', () => {
    const result = researchCallbackPayloadSchema.safeParse({
      submission_id: 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11',
      dossiers: [
        {
          gap_id: 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a22',
          sources: [baseSource],
          conflicts: ['sources disagree about pricing cadence'],
          overall_coverage: 'partial',
        },
      ],
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.dossiers).toHaveLength(1);
      expect(result.data.dossiers[0].conflicts).toHaveLength(0);
      expect(result.data.dossiers[0].sources).toHaveLength(1);
    }
  });

  it('drops a malformed dossier but keeps its valid siblings', () => {
    const result = researchCallbackPayloadSchema.safeParse({
      submission_id: 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11',
      dossiers: [
        { gap_id: 'not-a-uuid', sources: [], overall_coverage: 'none' },
        {
          gap_id: 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a22',
          sources: [baseSource],
          overall_coverage: 'full',
        },
      ],
    });
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.dossiers).toHaveLength(1);
  });
});
