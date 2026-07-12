import { describe, it, expect } from 'vitest';
import { playbookStepSchema, synthesizeCallbackPayloadSchema } from '../synthesize';

const VALID_UUID = 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11';

const validStep = {
  step_number: 1,
  action: 'Create a landing page on Carrd with value proposition headline',
  tools_required: ['Carrd', 'Unsplash'],
  automation_tier: 'semi' as const,
  success_criteria: 'Page loads in <3s with working CTA button',
  estimated_cost_usd: 19,
  estimated_hours: 2,
  fallback: 'Use free Notion page if Carrd fails',
  dependencies: [],
  data_handling: 'none' as const,
};

const validMvt = {
  core_assumption: 'Freelancers will pay $29/month for automated invoice follow-ups',
  test_type: 'Landing page + email capture + 100 targeted DMs',
  success_threshold: '5 signups from 100 landing page visitors (5% conversion)',
  failure_threshold: '0 signups from 200 visitors',
  ambiguous_zone: '1-4 signups from 200 visitors — run second MVT with different angle',
  estimated_cost_usd: 75,
  estimated_hours: 8,
  mvt_score: 3.2,
  step_numbers: [1, 2, 3],
};

const validAbandonCriteria = {
  max_iterations: 5,
  max_total_spend_usd: 500,
  max_wall_clock_days: 30,
  zero_signal_after_mvt: true,
  declining_trend_iterations: 3,
  core_assumption_miss_multiplier: 3,
};

const validPlaybook = {
  steps: [
    validStep,
    { ...validStep, step_number: 2, action: 'Write 100 targeted DMs to freelancers on LinkedIn', dependencies: [1] },
    { ...validStep, step_number: 3, action: 'Track signups and measure conversion rate', dependencies: [1, 2] },
  ],
  mvt: validMvt,
  budget_cap_usd: 200,
  time_budget_days: 14,
  abandon_criteria: validAbandonCriteria,
};

const validPayload = {
  submission_id: VALID_UUID,
  playbook: validPlaybook,
  metadata: {
    extraction_duration_ms: 15000,
    model_version: 'claude-sonnet-4-6',
    input_tokens: 20000,
    output_tokens: 12000,
  },
};

describe('synthesizeCallbackPayloadSchema', () => {
  it('accepts a valid single playbook callback', () => {
    const result = synthesizeCallbackPayloadSchema.safeParse(validPayload);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.playbook).toBeDefined();
      expect(result.data.playbook!.steps).toHaveLength(3);
      expect(result.data.playbook!.mvt.core_assumption).toContain('Freelancers');
    }
  });

  it('accepts a valid experiment callback with 2 variants', () => {
    const experimentPayload = {
      submission_id: VALID_UUID,
      experiment: {
        test_variable: 'Pricing model',
        hypothesis: 'Flat monthly pricing converts better than per-invoice pricing for freelancers',
        variants: [
          {
            variant_label: 'A: Flat $29/month',
            variant_diff: 'Landing page shows flat monthly pricing',
            playbook: validPlaybook,
          },
          {
            variant_label: 'B: $0.50/invoice',
            variant_diff: 'Landing page shows per-invoice pricing',
            playbook: {
              ...validPlaybook,
              steps: [
                { ...validStep, action: 'Create landing page with per-invoice pricing' },
                { ...validStep, step_number: 2, action: 'Send 100 DMs with per-invoice pitch', dependencies: [1] },
              ],
            },
          },
        ],
      },
    };
    const result = synthesizeCallbackPayloadSchema.safeParse(experimentPayload);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.experiment).toBeDefined();
      expect(result.data.experiment!.variants).toHaveLength(2);
      expect(result.data.experiment!.test_variable).toBe('Pricing model');
    }
  });

  it('rejects missing both playbook and experiment (non-error)', () => {
    const payload = {
      submission_id: VALID_UUID,
      metadata: { model_version: 'claude-sonnet-4-6' },
    };
    const result = synthesizeCallbackPayloadSchema.safeParse(payload);
    expect(result.success).toBe(false);
  });

  it('accepts an error callback with just error flag', () => {
    const errorPayload = {
      submission_id: VALID_UUID,
      error: true,
      error_message: 'Synthesis failed: insufficient research data for playbook generation',
    };
    const result = synthesizeCallbackPayloadSchema.safeParse(errorPayload);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.error).toBe(true);
      expect(result.data.error_message).toContain('insufficient research data');
    }
  });

  it('validates step_number must be >= 1', () => {
    const payload = {
      ...validPayload,
      playbook: {
        ...validPlaybook,
        steps: [{ ...validStep, step_number: 0 }],
      },
    };
    const result = synthesizeCallbackPayloadSchema.safeParse(payload);
    expect(result.success).toBe(false);
  });

  it('validates MVT step_numbers reference positive integers', () => {
    const payload = {
      ...validPayload,
      playbook: {
        ...validPlaybook,
        mvt: {
          ...validMvt,
          step_numbers: [0, -1],
        },
      },
    };
    const result = synthesizeCallbackPayloadSchema.safeParse(payload);
    expect(result.success).toBe(false);
  });

  it('applies abandon criteria defaults', () => {
    const minimalAbandon = {
      max_total_spend_usd: 500,
    };
    const payload = {
      ...validPayload,
      playbook: {
        ...validPlaybook,
        abandon_criteria: minimalAbandon,
      },
    };
    const result = synthesizeCallbackPayloadSchema.safeParse(payload);
    expect(result.success).toBe(true);
    if (result.success) {
      const criteria = result.data.playbook!.abandon_criteria;
      expect(criteria.max_iterations).toBe(5);
      expect(criteria.max_wall_clock_days).toBe(30);
      expect(criteria.zero_signal_after_mvt).toBe(true);
      expect(criteria.declining_trend_iterations).toBe(3);
      expect(criteria.core_assumption_miss_multiplier).toBe(3);
    }
  });

  it('rejects invalid automation_tier', () => {
    const payload = {
      ...validPayload,
      playbook: {
        ...validPlaybook,
        steps: [{ ...validStep, automation_tier: 'ai_powered' }],
      },
    };
    const result = synthesizeCallbackPayloadSchema.safeParse(payload);
    expect(result.success).toBe(false);
  });
});

// ─── M6: step origin (provenance) ────────────────────────────────────────────

describe('playbookStepSchema origin', () => {
  it('accepts a step without origin (backward compatible)', () => {
    const result = playbookStepSchema.safeParse(validStep);
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.origin).toBeUndefined();
  });

  it('accepts a library origin with a uuid library_process_id', () => {
    const result = playbookStepSchema.safeParse({
      ...validStep,
      origin: { type: 'library', library_process_id: VALID_UUID },
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.origin?.type).toBe('library');
      expect(result.data.origin?.library_process_id).toBe(VALID_UUID);
    }
  });

  it('accepts a null library_process_id and partial origin objects', () => {
    expect(
      playbookStepSchema.safeParse({
        ...validStep,
        origin: { type: 'synthesized', library_process_id: null },
      }).success,
    ).toBe(true);
    expect(playbookStepSchema.safeParse({ ...validStep, origin: {} }).success).toBe(true);
    expect(
      playbookStepSchema.safeParse({ ...validStep, origin: { type: 'research' } }).success,
    ).toBe(true);
  });

  it('degrades an invalid origin instead of rejecting the step (provenance is auxiliary)', () => {
    // A malformed origin 400'd the whole playbook in production (the model
    // emitted a non-uuid library id) — losing an entire synthesize run over
    // metadata. Invalid pieces now degrade to undefined/null.
    const badType = playbookStepSchema.safeParse({
      ...validStep,
      origin: { type: 'youtube' },
    });
    expect(badType.success).toBe(true);
    if (badType.success) expect(badType.data.origin?.type).toBeUndefined();

    const badId = playbookStepSchema.safeParse({
      ...validStep,
      origin: { type: 'library', library_process_id: 'not-a-uuid' },
    });
    expect(badId.success).toBe(true);
    if (badId.success) {
      expect(badId.data.origin?.type).toBe('library');
      expect(badId.data.origin?.library_process_id).toBeNull();
    }
  });

  it('origin survives full callback parsing', () => {
    const payload = {
      ...validPayload,
      playbook: {
        ...validPlaybook,
        steps: [
          { ...validStep, origin: { type: 'library', library_process_id: VALID_UUID } },
        ],
      },
    };
    const result = synthesizeCallbackPayloadSchema.safeParse(payload);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.playbook!.steps[0].origin?.library_process_id).toBe(VALID_UUID);
    }
  });
});
