import { describe, it, expect } from 'vitest';
import { diagnoseCallbackPayloadSchema } from '../diagnose';

describe('diagnoseCallbackPayloadSchema', () => {
  const validPayload = {
    submission_id: '550e8400-e29b-41d4-a716-446655440000',
    performance_report_id: '550e8400-e29b-41d4-a716-446655440001',
    execution_log_id: '550e8400-e29b-41d4-a716-446655440002',
    classification: 'partial',
    recommendation: 'tweak',
    hypotheses: [
      {
        description: 'Landing page CTA is too vague',
        confidence: 0.8,
        test_cost_usd: 0,
        test_time_hours: 2,
        evidence_for: ['Low click-through rate on CTA'],
        evidence_against: [],
      },
    ],
  };

  it('validates a complete payload', () => {
    const result = diagnoseCallbackPayloadSchema.safeParse(validPayload);
    expect(result.success).toBe(true);
  });

  it('validates payload with change_request', () => {
    const result = diagnoseCallbackPayloadSchema.safeParse({
      ...validPayload,
      change_request: {
        changes: [
          {
            change_type: 'modify',
            description: 'Change CTA text',
            rationale: 'Current CTA has low click-through',
          },
        ],
      },
    });
    expect(result.success).toBe(true);
  });

  it('validates payload with gap_addendum', () => {
    const result = diagnoseCallbackPayloadSchema.safeParse({
      ...validPayload,
      gap_addendum: {
        gaps: [
          {
            stage: 'execution',
            description: 'Missing A/B testing capability',
            severity: 4,
            researchability: 'high',
          },
        ],
      },
    });
    expect(result.success).toBe(true);
  });

  it('clamps gap_addendum severity above 5 to the gaps table 1-5 range', () => {
    // Clamped, not rejected — an out-of-range severity from the model must
    // not discard the whole diagnosis.
    const result = diagnoseCallbackPayloadSchema.safeParse({
      ...validPayload,
      gap_addendum: {
        gaps: [
          {
            stage: 'execution',
            description: 'Missing A/B testing capability',
            severity: 7,
            researchability: 'high',
          },
        ],
      },
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.gap_addendum?.gaps[0].severity).toBe(5);
    }
  });

  it('accepts gap_addendum researchability experiment_only', () => {
    const result = diagnoseCallbackPayloadSchema.safeParse({
      ...validPayload,
      gap_addendum: {
        gaps: [
          {
            stage: 'execution',
            description: 'Only testable via live experiment',
            severity: 3,
            researchability: 'experiment_only',
          },
        ],
      },
    });
    expect(result.success).toBe(true);
  });

  it('rejects invalid classification', () => {
    const result = diagnoseCallbackPayloadSchema.safeParse({
      ...validPayload,
      classification: 'maybe',
    });
    expect(result.success).toBe(false);
  });

  it('rejects invalid recommendation', () => {
    const result = diagnoseCallbackPayloadSchema.safeParse({
      ...validPayload,
      recommendation: 'do_nothing',
    });
    expect(result.success).toBe(false);
  });

  it('rejects hypothesis with confidence > 1', () => {
    const result = diagnoseCallbackPayloadSchema.safeParse({
      ...validPayload,
      hypotheses: [{ description: 'test', confidence: 1.5 }],
    });
    expect(result.success).toBe(false);
  });

  it('validates error payload', () => {
    const result = diagnoseCallbackPayloadSchema.safeParse({
      ...validPayload,
      error: true,
      error_message: 'Claude failed',
    });
    expect(result.success).toBe(true);
  });

  it('validates minimal payload without optional fields', () => {
    const result = diagnoseCallbackPayloadSchema.safeParse({
      submission_id: '550e8400-e29b-41d4-a716-446655440000',
      performance_report_id: '550e8400-e29b-41d4-a716-446655440001',
      execution_log_id: '550e8400-e29b-41d4-a716-446655440002',
      classification: 'working',
      recommendation: 'tweak',
    });
    expect(result.success).toBe(true);
  });

  it('validates payload with regression fields', () => {
    const result = diagnoseCallbackPayloadSchema.safeParse({
      ...validPayload,
      regression_detected: true,
      regression_vs_iteration: 2,
    });
    expect(result.success).toBe(true);
  });

  it('validates abandon payload with is_final', () => {
    const result = diagnoseCallbackPayloadSchema.safeParse({
      ...validPayload,
      recommendation: 'abandon',
      abandon_criteria_triggered: 'declining_3_iterations',
      is_final: true,
    });
    expect(result.success).toBe(true);
  });
});
