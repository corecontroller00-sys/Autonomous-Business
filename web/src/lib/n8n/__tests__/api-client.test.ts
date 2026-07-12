import { describe, it, expect } from 'vitest';
import { buildDeployPayload } from '../api-client';

describe('buildDeployPayload', () => {
  it('wraps workflow JSON in n8n create-workflow format', () => {
    const workflowJson = {
      name: 'Test',
      nodes: [{ id: '1', type: 'webhook', position: [0, 0] }],
      connections: {},
    };
    const result = buildDeployPayload(workflowJson, 'My Business Workflow v1');
    expect(result.name).toBe('My Business Workflow v1');
    expect(result.nodes).toEqual(workflowJson.nodes);
    expect(result.connections).toEqual(workflowJson.connections);
    expect(result.active).toBe(false);
  });

  it('uses default settings when not provided', () => {
    const result = buildDeployPayload({ nodes: [] }, 'Test');
    expect(result.settings).toEqual({ executionOrder: 'v1' });
  });

  it('preserves custom settings from workflow JSON', () => {
    const result = buildDeployPayload(
      { nodes: [], settings: { executionOrder: 'v0', saveManualExecutions: true } },
      'Test',
    );
    expect(result.settings).toEqual({ executionOrder: 'v0', saveManualExecutions: true });
  });
});
