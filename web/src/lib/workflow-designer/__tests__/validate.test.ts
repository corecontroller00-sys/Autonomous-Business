import { describe, it, expect } from 'vitest';
import { validateWorkflowJson } from '../validate';

function minimalWorkflow(): Record<string, unknown> {
  return {
    name: 'Test Workflow',
    nodes: [
      {
        id: 'a1',
        name: 'Manual Trigger',
        type: 'n8n-nodes-base.manualTrigger',
        typeVersion: 1,
        position: [0, 0],
        parameters: {},
      },
      {
        id: 'b2',
        name: 'Do Work',
        type: 'n8n-nodes-base.code',
        typeVersion: 2,
        position: [220, 0],
        parameters: { jsCode: 'return $input.all();' },
      },
    ],
    connections: {
      'Manual Trigger': { main: [[{ node: 'Do Work', type: 'main', index: 0 }]] },
    },
    settings: { executionOrder: 'v1' },
  };
}

describe('validateWorkflowJson', () => {
  it('passes a valid minimal workflow', () => {
    const result = validateWorkflowJson(minimalWorkflow());
    expect(result.issues).toEqual([]);
    expect(result.valid).toBe(true);
    expect(result.sanitized).not.toBeNull();
  });

  it('rejects non-object input', () => {
    expect(validateWorkflowJson('nope').valid).toBe(false);
    expect(validateWorkflowJson(null).sanitized).toBeNull();
    expect(validateWorkflowJson([1, 2]).valid).toBe(false);
  });

  it('fails when there is no trigger node', () => {
    const wf = minimalWorkflow();
    (wf.nodes as Record<string, unknown>[])[0].type = 'n8n-nodes-base.code';
    const result = validateWorkflowJson(wf);
    expect(result.valid).toBe(false);
    expect(result.issues.join('\n')).toContain('no trigger node');
  });

  it('fails on dangling connection targets and sources', () => {
    const wf = minimalWorkflow();
    (wf.connections as Record<string, unknown>)['Ghost Node'] = {
      main: [[{ node: 'Nowhere', type: 'main', index: 0 }]],
    };
    const result = validateWorkflowJson(wf);
    expect(result.valid).toBe(false);
    const text = result.issues.join('\n');
    expect(text).toContain('connection source "Ghost Node"');
    expect(text).toContain('targets a non-existent node');
  });

  it('rejects the forbidden error connection key', () => {
    const wf = minimalWorkflow();
    (wf.connections as Record<string, Record<string, unknown>>)['Do Work'] = {
      error: [[{ node: 'Manual Trigger', type: 'main', index: 0 }]],
    };
    const result = validateWorkflowJson(wf);
    expect(result.valid).toBe(false);
    expect(result.issues.join('\n')).toContain('forbidden output key "error"');
  });

  it('fails on missing node fields and duplicate names', () => {
    const wf = minimalWorkflow();
    const nodes = wf.nodes as Record<string, unknown>[];
    delete nodes[1].typeVersion;
    nodes.push({ ...nodes[0] }); // duplicate name + id
    const result = validateWorkflowJson(wf);
    const text = result.issues.join('\n');
    expect(text).toContain('missing/invalid field: typeVersion');
    expect(text).toContain('duplicate node name');
    expect(text).toContain('duplicate node id');
  });

  it('flags unresolved $(Node) expression references', () => {
    const wf = minimalWorkflow();
    (wf.nodes as Record<string, Record<string, unknown>>[])[1].parameters = {
      jsCode: "return $('Missing Node').first().json;",
    };
    const result = validateWorkflowJson(wf);
    expect(result.issues.join('\n')).toContain("$('Missing Node')");
  });

  it('flags real-looking credentials but allows placeholders', () => {
    const wf = minimalWorkflow();
    (wf.nodes as Record<string, Record<string, unknown>>[])[1].parameters = {
      api_key: 'sk-live-abcdef1234567890abcdef',
      password: 'REPLACE_WITH_SERVICE_PASSWORD_VALUE',
      clientSecret: 'REPLACE_WITH_CLIENT_SECRET',
    };
    const result = validateWorkflowJson(wf);
    expect(result.valid).toBe(false);
    const credIssues = result.issues.filter((i) => i.includes('real credential'));
    expect(credIssues).toHaveLength(1);
    expect(credIssues[0]).toContain('api_key');
  });

  it('sanitizes to the allowed n8n create fields only', () => {
    const wf = {
      ...minimalWorkflow(),
      active: true,
      id: 'should-be-dropped',
      pinData: {},
      tags: ['x'],
    };
    const result = validateWorkflowJson(wf);
    // Extra top-level fields do not invalidate — they are sanitized away.
    expect(result.valid).toBe(true);
    expect(Object.keys(result.sanitized!).sort()).toEqual(
      ['connections', 'name', 'nodes', 'settings'].sort(),
    );
  });

  it('defaults settings when missing', () => {
    const wf = minimalWorkflow();
    delete (wf as Record<string, unknown>).settings;
    const result = validateWorkflowJson(wf);
    expect(result.sanitized!.settings).toEqual({ executionOrder: 'v1' });
  });
});
