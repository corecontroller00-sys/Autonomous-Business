import { describe, it, expect } from 'vitest';
import { compileSpecToPrompt } from '../prompt';
import type { WorkflowSpec } from '../types';

const baseSpec: WorkflowSpec = {
  name: 'Keyword Validation',
  description: 'Validate keywords before building.',
  trigger: { type: 'manual' },
  inputs: [{ name: 'competitor_app', description: 'Competitor app name', example: 'Calm' }],
  steps: [
    {
      stepNumber: 1,
      title: 'Pull keywords',
      instruction: 'Extract indexed keywords from the competitor.',
      mode: 'automate',
      toolHint: 'ASO Mobile',
      credentialKey: 'aso_mobile_api_key',
    },
    {
      stepNumber: 2,
      title: 'Approve keyword list',
      instruction: 'A human reviews the candidate keywords.',
      mode: 'human_gate',
    },
    {
      stepNumber: 3,
      title: 'Build the app',
      instruction: 'Out of scope for this workflow.',
      mode: 'skip',
    },
  ],
  outputs: [{ name: 'validated_keywords', description: 'Keywords passing all filters' }],
  errorPolicy: 'stop',
  reusable: false,
};

describe('compileSpecToPrompt', () => {
  const prompt = compileSpecToPrompt(baseSpec);

  it('embeds the hard output rules', () => {
    expect(prompt).toContain('Output ONLY one valid JSON object');
    expect(prompt).toContain('No markdown fences');
    expect(prompt).toContain('"name", "nodes", "connections", "settings"');
    expect(prompt).toContain('"typeVersion"');
    expect(prompt).toContain('"position"');
    expect(prompt).toContain('exactly one trigger node');
    expect(prompt).toContain('existing node names');
    expect(prompt).toContain('ONLY the "main" connection key');
    expect(prompt).toContain('stickyNote');
  });

  it('forbids real credentials and names the placeholder scheme', () => {
    expect(prompt).toContain('NEVER include real credentials');
    expect(prompt).toContain('REPLACE_WITH_<CREDENTIAL_KEY>');
    // Per-step credential key is upper-snake-cased into the placeholder
    expect(prompt).toContain('REPLACE_WITH_ASO_MOBILE_API_KEY');
  });

  it('enumerates every step with its mode', () => {
    expect(prompt).toContain('### Step 1: Pull keywords [mode: automate]');
    expect(prompt).toContain('### Step 2: Approve keyword list [mode: human_gate]');
    expect(prompt).toContain('### Step 3: Build the app [mode: skip]');
    expect(prompt).toContain('Tool hint: ASO Mobile');
    expect(prompt).toContain('1 human_gate step(s), and 1 skip step(s)');
  });

  it('renders human_gate steps as explicit approval nodes named after the step', () => {
    expect(prompt).toContain('n8n-nodes-base.wait');
    expect(prompt).toContain('Human gate steps: #2 Approve keyword list');
  });

  it('lists skip steps for the sticky note and omits them from nodes', () => {
    expect(prompt).toContain('must NOT become workflow nodes');
    expect(prompt).toContain('Skipped steps: #3 Build the app');
  });

  it('matches the trigger to the spec (manual / webhook / schedule / reusable)', () => {
    expect(prompt).toContain('n8n-nodes-base.manualTrigger');

    const webhook = compileSpecToPrompt({
      ...baseSpec,
      trigger: { type: 'webhook', config: { path: 'kw-check' } },
    });
    expect(webhook).toContain('n8n-nodes-base.webhook');
    expect(webhook).toContain('"kw-check"');

    const schedule = compileSpecToPrompt({
      ...baseSpec,
      trigger: { type: 'schedule', config: { cron: '0 9 * * 1' } },
    });
    expect(schedule).toContain('n8n-nodes-base.scheduleTrigger');
    expect(schedule).toContain('0 9 * * 1');

    const reusable = compileSpecToPrompt({ ...baseSpec, reusable: true });
    expect(reusable).toContain('n8n-nodes-base.executeWorkflowTrigger');
    expect(reusable).toContain('REUSABLE SUB-WORKFLOW');
  });

  it('renders the error policy', () => {
    expect(prompt).toContain('Error policy: STOP');
    const flagged = compileSpecToPrompt({ ...baseSpec, errorPolicy: 'continue_and_flag' });
    expect(flagged).toContain('CONTINUE AND FLAG');
    expect(flagged).toContain('continueRegularOutput');
  });

  it('includes inputs and outputs', () => {
    expect(prompt).toContain('competitor_app: Competitor app name (example: Calm)');
    expect(prompt).toContain('validated_keywords: Keywords passing all filters');
  });
});
