import { describe, it, expect } from 'vitest';
import { planRevisionCallbackPayloadSchema } from '../plan-revision';

describe('planRevisionCallbackPayloadSchema', () => {
  it('validates a successful plan revision callback', () => {
    const payload = {
      submission_id: 'a1b2c3d4-e5f6-7890-abcd-ef1234567890',
      playbook_id: 'b1b2c3d4-e5f6-7890-abcd-ef1234567890',
      workflow_json: {
        name: 'Test Workflow',
        nodes: [{ id: '1', type: 'n8n-nodes-base.webhook', position: [0, 0] }],
        connections: {},
      },
      automation_assessment: [
        {
          step_number: 1,
          original_tier: 'manual',
          assessed_tier: 'full',
          matched_tool: 'google_sheets',
          credential_available: true,
          status: 'ready',
          n8n_node_config: { type: 'n8n-nodes-base.googleSheets' },
        },
      ],
      estimated_cost_usd: 12.50,
      steps_automatable: 8,
      steps_manual: 2,
      steps_needs_setup: 1,
    };
    const result = planRevisionCallbackPayloadSchema.safeParse(payload);
    expect(result.success).toBe(true);
  });

  it('validates error payload', () => {
    const payload = {
      submission_id: 'a1b2c3d4-e5f6-7890-abcd-ef1234567890',
      playbook_id: 'b1b2c3d4-e5f6-7890-abcd-ef1234567890',
      error: true,
      error_message: 'Failed to build workflow',
    };
    const result = planRevisionCallbackPayloadSchema.safeParse(payload);
    expect(result.success).toBe(true);
  });

  it('validates minimal payload', () => {
    const payload = {
      submission_id: 'a1b2c3d4-e5f6-7890-abcd-ef1234567890',
      playbook_id: 'b1b2c3d4-e5f6-7890-abcd-ef1234567890',
    };
    const result = planRevisionCallbackPayloadSchema.safeParse(payload);
    expect(result.success).toBe(true);
  });

  it('rejects invalid UUID', () => {
    const payload = {
      submission_id: 'not-a-uuid',
      playbook_id: 'b1b2c3d4-e5f6-7890-abcd-ef1234567890',
    };
    const result = planRevisionCallbackPayloadSchema.safeParse(payload);
    expect(result.success).toBe(false);
  });
});
