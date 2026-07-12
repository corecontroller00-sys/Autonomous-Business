import { describe, it, expect } from 'vitest';
import {
  workflowGenCallbackSchema,
  reconstructWorkflowJson,
  computeNextVersion,
} from '../callback';

describe('workflowGenCallbackSchema', () => {
  it('parses a top-level-spread success payload', () => {
    const payload = {
      // workflow keys spread at top level by the parser
      name: 'Generated Workflow',
      nodes: [{ id: 'a', name: 'Trigger' }],
      connections: {},
      settings: { executionOrder: 'v1' },
      // passthrough + parser metadata
      spec_id: '3f1c8a34-1111-2222-3333-444455556666',
      library_process_id: '0b530813-b6a9-48b9-95ca-1a814cb26f52',
      run_id: 'workflow_gen_x_123',
      phase: 'workflow_gen',
      metadata: { total_cost_usd: 0.12, model_version: 'claude-sonnet-4-6', duration_ms: 90000 },
    };
    const parsed = workflowGenCallbackSchema.safeParse(payload);
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.spec_id).toBe('3f1c8a34-1111-2222-3333-444455556666');
      expect(parsed.data.metadata?.total_cost_usd).toBe(0.12);
      // workflow keys survive the loose parse
      expect((parsed.data as Record<string, unknown>).nodes).toBeDefined();
    }
  });

  it('parses an error payload', () => {
    const parsed = workflowGenCallbackSchema.safeParse({
      spec_id: 'x',
      error: true,
      error_message: 'Claude CLI timed out',
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) expect(parsed.data.error).toBe(true);
  });

  it('is lenient on garbage — malformed fields do not reject the payload', () => {
    const parsed = workflowGenCallbackSchema.safeParse({
      metadata: 'not-an-object',
      error: 'not-a-boolean',
      error_message: 42,
      nodes: 'still-not-an-array',
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.metadata).toBeUndefined();
      expect(parsed.data.error).toBeUndefined();
    }
  });
});

describe('reconstructWorkflowJson', () => {
  it('picks exactly the workflow keys from the top-level spread', () => {
    const wf = reconstructWorkflowJson({
      name: 'WF',
      nodes: [{ id: 'a' }],
      connections: { A: {} },
      settings: { executionOrder: 'v1' },
      spec_id: 'x',
      run_id: 'y',
      phase: 'workflow_gen',
      metadata: {},
    });
    expect(wf).not.toBeNull();
    expect(Object.keys(wf!).sort()).toEqual(
      ['connections', 'name', 'nodes', 'settings'].sort(),
    );
    expect(wf!.name).toBe('WF');
  });

  it('returns null when there is no nodes array (garbage / error payloads)', () => {
    expect(reconstructWorkflowJson({ spec_id: 'x', error: true })).toBeNull();
    expect(reconstructWorkflowJson({ nodes: 'nope' })).toBeNull();
    expect(reconstructWorkflowJson({})).toBeNull();
  });
});

describe('computeNextVersion', () => {
  it('starts at 1 and increments past the max', () => {
    expect(computeNextVersion([])).toBe(1);
    expect(computeNextVersion([1])).toBe(2);
    expect(computeNextVersion([3, 1, 2])).toBe(4);
    // Gaps don't matter — always max+1
    expect(computeNextVersion([5])).toBe(6);
  });
});
