import { describe, it, expect } from 'vitest';
import { executeCallbackPayloadSchema, executionActionSchema } from '../execute';

const VALID_UUID = 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11';
const VALID_UUID_2 = 'b1ffcd00-0d1c-4f09-8c7e-7cc0ce491b22';

const validAction = {
  step_id: VALID_UUID,
  action_taken: 'Created landing page on Carrd',
  parameters: { template: 'startup-v2', domain: 'test.carrd.co' },
  artifacts: [
    {
      type: 'landing_page',
      url_or_path: 'https://test.carrd.co',
      created_at: '2026-03-05T12:00:00Z',
    },
  ],
  result: 'success' as const,
  cost_usd: 9.99,
  duration_seconds: 120,
  pii_handled: false,
};

describe('executeCallbackPayloadSchema', () => {
  it('accepts a valid callback with actions', () => {
    const result = executeCallbackPayloadSchema.safeParse({
      execution_log_id: VALID_UUID,
      actions: [validAction],
      completed: false,
      total_spend_usd: 9.99,
    });
    expect(result.success).toBe(true);
  });

  it('accepts a valid completed callback', () => {
    const result = executeCallbackPayloadSchema.safeParse({
      execution_log_id: VALID_UUID,
      actions: [validAction],
      completed: true,
      total_spend_usd: 25.0,
      metadata: { duration_ms: 45000 },
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.completed).toBe(true);
      expect(result.data.total_spend_usd).toBe(25.0);
    }
  });

  it('accepts an error callback', () => {
    const result = executeCallbackPayloadSchema.safeParse({
      execution_log_id: VALID_UUID,
      actions: [],
      error: true,
      error_message: 'Service adapter timed out',
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.error).toBe(true);
      expect(result.data.error_message).toBe('Service adapter timed out');
    }
  });

  it('rejects invalid result value', () => {
    const result = executeCallbackPayloadSchema.safeParse({
      execution_log_id: VALID_UUID,
      actions: [{ ...validAction, result: 'exploded' }],
    });
    expect(result.success).toBe(false);
  });

  it('rejects missing step_id', () => {
    const { step_id: _, ...actionWithoutStepId } = validAction;
    const result = executeCallbackPayloadSchema.safeParse({
      execution_log_id: VALID_UUID,
      actions: [actionWithoutStepId],
    });
    expect(result.success).toBe(false);
  });

  it('defaults cost_usd to 0 when omitted', () => {
    const { cost_usd: _, ...actionWithoutCost } = validAction;
    const result = executionActionSchema.safeParse(actionWithoutCost);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.cost_usd).toBe(0);
    }
  });

  it('rejects non-UUID execution_log_id', () => {
    const result = executeCallbackPayloadSchema.safeParse({
      execution_log_id: 'not-a-uuid',
      actions: [],
    });
    expect(result.success).toBe(false);
  });

  it('accepts action with budget_authorization_id', () => {
    const result = executionActionSchema.safeParse({
      ...validAction,
      budget_authorization_id: VALID_UUID_2,
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.budget_authorization_id).toBe(VALID_UUID_2);
    }
  });
});
