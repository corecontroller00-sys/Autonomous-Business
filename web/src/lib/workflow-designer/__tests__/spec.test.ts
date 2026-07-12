import { describe, it, expect } from 'vitest';
import { buildDefaultSpec } from '../spec';
import { workflowSpecSchema } from '../types';

// Trimmed contentSnapshot fixture in the real library shape (see the ASO
// process: steps[] with step_number/title/instruction, tools[] with
// tool_name/purpose/is_required).
const fixtureProcess = {
  name: 'ASO-First App Idea Validation',
  summary: 'Validate app ideas from App Store search demand before building.',
  goal: 'Identify and validate app ideas based on proven search demand',
  expectedOutcome:
    '2-10 validated keywords with traffic ~30 and difficulty under 40',
  prerequisites: [
    'Access to ASO Mobile (keyword discovery tool)',
    'Access to App Radar or MobileAction (difficulty scoring)',
  ],
  contentSnapshot: {
    steps: [
      {
        step_number: 2,
        title: 'Score keyword difficulty in App Radar',
        instruction:
          'Import candidate keywords into App Radar and filter difficulty under 40.',
        tips: [],
        gotchas: [],
      },
      {
        step_number: 1,
        title: 'Extract competitor keywords',
        instruction:
          "Enter the competitor's app name into ASO Mobile's keyword finder.",
        tips: ['Collect 6-10 keywords'],
        gotchas: [],
      },
      {
        step_number: 3,
        title: 'Manually examine search results',
        instruction:
          'Search each keyword in the iOS App Store and check title competition.',
      },
    ],
    tools: [
      { tool_name: 'ASO Mobile', purpose: 'keyword discovery', is_required: true },
      { tool_name: 'App Radar', purpose: 'difficulty scoring', is_required: true },
    ],
    common_mistakes: [],
    metrics: [],
    techniques: [],
    decision_frameworks: [],
  },
};

describe('buildDefaultSpec', () => {
  it('derives a spec that validates against workflowSpecSchema', () => {
    const spec = buildDefaultSpec(fixtureProcess);
    const parsed = workflowSpecSchema.safeParse(spec);
    expect(parsed.success).toBe(true);
  });

  it('uses the process name, summary description, and manual trigger', () => {
    const spec = buildDefaultSpec(fixtureProcess);
    expect(spec.name).toBe('ASO-First App Idea Validation');
    expect(spec.description).toContain('Validate app ideas');
    expect(spec.trigger.type).toBe('manual');
    expect(spec.reusable).toBe(false);
    expect(spec.errorPolicy).toBe('stop');
  });

  it('maps snapshot steps sorted by step_number with mode automate', () => {
    const spec = buildDefaultSpec(fixtureProcess);
    expect(spec.steps).toHaveLength(3);
    expect(spec.steps.map((s) => s.stepNumber)).toEqual([1, 2, 3]);
    expect(spec.steps[0].title).toBe('Extract competitor keywords');
    expect(spec.steps[0].instruction).toContain('ASO Mobile');
    expect(spec.steps.every((s) => s.mode === 'automate')).toBe(true);
  });

  it('assigns toolHint only when the tool name appears in the step text', () => {
    const spec = buildDefaultSpec(fixtureProcess);
    expect(spec.steps[0].toolHint).toBe('ASO Mobile');
    expect(spec.steps[1].toolHint).toBe('App Radar');
    // Step 3 mentions no snapshot tool → no hint
    expect(spec.steps[2].toolHint).toBeUndefined();
  });

  it('derives inputs from prerequisites and outputs from expected outcome', () => {
    const spec = buildDefaultSpec(fixtureProcess);
    expect(spec.inputs).toHaveLength(2);
    expect(spec.inputs[0].description).toContain('ASO Mobile');
    expect(spec.inputs[0].name).toMatch(/^[a-z0-9_]+$/);
    expect(spec.outputs).toHaveLength(1);
    expect(spec.outputs[0].description).toContain('validated keywords');
  });

  it('survives a degenerate process with no snapshot', () => {
    const spec = buildDefaultSpec({ name: 'Empty', contentSnapshot: null });
    expect(spec.steps.length).toBeGreaterThanOrEqual(1);
    expect(workflowSpecSchema.safeParse(spec).success).toBe(true);
  });
});
