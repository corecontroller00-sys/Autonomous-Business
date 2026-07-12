/**
 * Unit tests for evaluateAutoApproval — the PURE autonomy decision function.
 * No DB access: the ApprovalContext carries everything.
 */

import { describe, it, expect } from 'vitest';
import {
  evaluateAutoApproval,
  DEFAULT_POLICY,
  type EffectivePolicy,
  type ApprovalContext,
  type GateForEvaluation,
} from '../autonomy';

function policy(overrides: Partial<EffectivePolicy> = {}): EffectivePolicy {
  return {
    autonomyLevel: 'full',
    maxAutoIterationCostUsd: 50,
    minBudgetRemainingUsd: 25,
    maxAutoApprovalsPerDay: 10,
    source: 'global',
    ...overrides,
  };
}

function ctx(overrides: Partial<ApprovalContext> = {}): ApprovalContext {
  return {
    iterationNumber: 2,
    cumulativeSpendUsd: 100,
    budgetCapUsd: 500,
    maxIterations: 5,
    estimatedNextIterationCostUsd: 30,
    oscillationDetected: false,
    autoApprovalsToday: 0,
    paused: false,
    previousBudgetCapUsd: 500,
    ...overrides,
  };
}

function gate(gateType: string, payload: Record<string, unknown> = {}): GateForEvaluation {
  return { gateType, payload };
}

const tweakGate = gate('iteration_continuation', { recommendation: 'tweak' });
const pivotGate = gate('iteration_continuation', { recommendation: 'pivot' });

describe('evaluateAutoApproval — kill switch', () => {
  it('refuses everything while paused, even at full autonomy', () => {
    const d = evaluateAutoApproval(tweakGate, policy(), ctx({ paused: true }));
    expect(d).toEqual({ approve: false, reason: 'kill_switch' });
  });

  it('kill switch wins over every other rule (checked first)', () => {
    const d = evaluateAutoApproval(
      gate('abandon_confirmation'),
      policy({ autonomyLevel: 'manual' }),
      ctx({ paused: true, oscillationDetected: true }),
    );
    expect(d.reason).toBe('kill_switch');
  });
});

describe('evaluateAutoApproval — never-auto-approved gate types at full autonomy', () => {
  for (const gateType of [
    'abandon_confirmation',
    'budget_authorization',
    'threshold_extension',
  ]) {
    it(`refuses ${gateType} at full`, () => {
      const d = evaluateAutoApproval(gate(gateType), policy({ autonomyLevel: 'full' }), ctx());
      expect(d).toEqual({ approve: false, reason: 'never_auto_approved' });
    });
  }

  it('refuses success confirmation (abandon_confirmation payload variant)', () => {
    const d = evaluateAutoApproval(
      gate('abandon_confirmation', { what: 'Confirm this business idea test succeeded' }),
      policy(),
      ctx(),
    );
    expect(d.reason).toBe('never_auto_approved');
  });
});

describe('evaluateAutoApproval — autonomy level × recommendation matrix', () => {
  it('manual refuses tweak', () => {
    const d = evaluateAutoApproval(tweakGate, policy({ autonomyLevel: 'manual' }), ctx());
    expect(d).toEqual({ approve: false, reason: 'manual_policy' });
  });

  it('manual refuses pivot', () => {
    const d = evaluateAutoApproval(pivotGate, policy({ autonomyLevel: 'manual' }), ctx());
    expect(d.reason).toBe('manual_policy');
  });

  it('semi approves tweak within caps', () => {
    const d = evaluateAutoApproval(tweakGate, policy({ autonomyLevel: 'semi' }), ctx());
    expect(d.approve).toBe(true);
  });

  it('semi refuses pivot', () => {
    const d = evaluateAutoApproval(pivotGate, policy({ autonomyLevel: 'semi' }), ctx());
    expect(d).toEqual({ approve: false, reason: 'pivot_requires_full' });
  });

  it('full approves tweak', () => {
    const d = evaluateAutoApproval(tweakGate, policy({ autonomyLevel: 'full' }), ctx());
    expect(d.approve).toBe(true);
  });

  it('full approves pivot within caps', () => {
    const d = evaluateAutoApproval(pivotGate, policy({ autonomyLevel: 'full' }), ctx());
    expect(d.approve).toBe(true);
  });

  it('refuses an unknown recommendation conservatively', () => {
    const d = evaluateAutoApproval(
      gate('iteration_continuation', { recommendation: 'research' }),
      policy(),
      ctx(),
    );
    expect(d).toEqual({ approve: false, reason: 'unsupported_recommendation' });
  });

  it('refuses a missing recommendation conservatively', () => {
    const d = evaluateAutoApproval(gate('iteration_continuation'), policy(), ctx());
    expect(d.reason).toBe('unsupported_recommendation');
  });
});

describe('evaluateAutoApproval — iteration cap edge', () => {
  it('allows when next iteration == maxIterations', () => {
    // iterationNumber 4 → next is 5, maxIterations 5 → allowed
    const d = evaluateAutoApproval(
      tweakGate,
      policy(),
      ctx({ iterationNumber: 4, maxIterations: 5 }),
    );
    expect(d.approve).toBe(true);
  });

  it('refuses when next iteration > maxIterations', () => {
    // iterationNumber 5 → next is 6 > 5 → refused
    const d = evaluateAutoApproval(
      tweakGate,
      policy(),
      ctx({ iterationNumber: 5, maxIterations: 5 }),
    );
    expect(d).toEqual({ approve: false, reason: 'iteration_cap' });
  });
});

describe('evaluateAutoApproval — budget floor', () => {
  it('refuses when budget remaining < minBudgetRemainingUsd', () => {
    const d = evaluateAutoApproval(
      tweakGate,
      policy({ minBudgetRemainingUsd: 25 }),
      ctx({ budgetCapUsd: 500, cumulativeSpendUsd: 480 }), // 20 remaining
    );
    expect(d).toEqual({ approve: false, reason: 'budget_floor' });
  });

  it('allows when budget remaining == minBudgetRemainingUsd', () => {
    const d = evaluateAutoApproval(
      tweakGate,
      policy({ minBudgetRemainingUsd: 25 }),
      ctx({ budgetCapUsd: 500, cumulativeSpendUsd: 475 }), // exactly 25 remaining
    );
    expect(d.approve).toBe(true);
  });
});

describe('evaluateAutoApproval — cost caps', () => {
  it('refuses unknown estimated cost at semi', () => {
    const d = evaluateAutoApproval(
      tweakGate,
      policy({ autonomyLevel: 'semi' }),
      ctx({ estimatedNextIterationCostUsd: null }),
    );
    expect(d).toEqual({ approve: false, reason: 'unknown_cost' });
  });

  it('refuses unknown estimated cost at full too (conservative)', () => {
    const d = evaluateAutoApproval(
      pivotGate,
      policy({ autonomyLevel: 'full' }),
      ctx({ estimatedNextIterationCostUsd: null }),
    );
    expect(d.reason).toBe('unknown_cost');
  });

  it('refuses when estimated cost exceeds maxAutoIterationCostUsd', () => {
    const d = evaluateAutoApproval(
      tweakGate,
      policy({ maxAutoIterationCostUsd: 50 }),
      ctx({ estimatedNextIterationCostUsd: 51 }),
    );
    expect(d).toEqual({ approve: false, reason: 'cost_cap' });
  });

  it('allows when estimated cost == maxAutoIterationCostUsd', () => {
    const d = evaluateAutoApproval(
      tweakGate,
      policy({ maxAutoIterationCostUsd: 50 }),
      ctx({ estimatedNextIterationCostUsd: 50 }),
    );
    expect(d.approve).toBe(true);
  });
});

describe('evaluateAutoApproval — rate limit and oscillation', () => {
  it('refuses at the daily rate limit', () => {
    const d = evaluateAutoApproval(
      tweakGate,
      policy({ maxAutoApprovalsPerDay: 10 }),
      ctx({ autoApprovalsToday: 10 }),
    );
    expect(d).toEqual({ approve: false, reason: 'rate_limit' });
  });

  it('allows just under the daily rate limit', () => {
    const d = evaluateAutoApproval(
      tweakGate,
      policy({ maxAutoApprovalsPerDay: 10 }),
      ctx({ autoApprovalsToday: 9 }),
    );
    expect(d.approve).toBe(true);
  });

  it('refuses on oscillation', () => {
    const d = evaluateAutoApproval(tweakGate, policy(), ctx({ oscillationDetected: true }));
    expect(d).toEqual({ approve: false, reason: 'oscillation' });
  });
});

describe('evaluateAutoApproval — playbook/revision re-approvals', () => {
  it('refuses a first-cycle playbook even at full autonomy', () => {
    const d = evaluateAutoApproval(
      gate('playbook_approval', { playbookIds: ['x'] }),
      policy({ autonomyLevel: 'full' }),
      ctx({ iterationNumber: 1 }),
    );
    expect(d).toEqual({ approve: false, reason: 'first_cycle_requires_human' });
  });

  it('approves an iteration-2 playbook re-approval at semi within caps', () => {
    const d = evaluateAutoApproval(
      gate('playbook_approval', { playbookIds: ['x'] }),
      policy({ autonomyLevel: 'semi' }),
      ctx({ iterationNumber: 2 }),
    );
    expect(d.approve).toBe(true);
  });

  it('approves an iteration-2 revision re-approval at semi within caps', () => {
    const d = evaluateAutoApproval(
      gate('revision_approval', { revisionId: 'r' }),
      policy({ autonomyLevel: 'semi' }),
      ctx({ iterationNumber: 2 }),
    );
    expect(d.approve).toBe(true);
  });

  it('refuses when the playbook budget cap increased past the last approved cap', () => {
    const d = evaluateAutoApproval(
      gate('playbook_approval', { playbookIds: ['x'], budgetCapUsd: 600 }),
      policy(),
      ctx({ iterationNumber: 2, previousBudgetCapUsd: 500 }),
    );
    expect(d).toEqual({ approve: false, reason: 'budget_cap_increase' });
  });

  it('uses ctx.budgetCapUsd as candidate cap when payload has none', () => {
    const d = evaluateAutoApproval(
      gate('playbook_approval', { playbookIds: ['x'] }),
      policy(),
      ctx({ iterationNumber: 2, budgetCapUsd: 600, previousBudgetCapUsd: 500 }),
    );
    expect(d.reason).toBe('budget_cap_increase');
  });

  it('allows a budget cap equal to the previous cap', () => {
    const d = evaluateAutoApproval(
      gate('playbook_approval', { playbookIds: ['x'], budgetCapUsd: 500 }),
      policy(),
      ctx({ iterationNumber: 2, previousBudgetCapUsd: 500 }),
    );
    expect(d.approve).toBe(true);
  });

  it('allows when the previous cap is unknown', () => {
    const d = evaluateAutoApproval(
      gate('playbook_approval', { playbookIds: ['x'], budgetCapUsd: 600 }),
      policy(),
      ctx({ iterationNumber: 2, previousBudgetCapUsd: null }),
    );
    expect(d.approve).toBe(true);
  });

  it('refuses re-approval with unknown estimated cost', () => {
    const d = evaluateAutoApproval(
      gate('revision_approval', {}),
      policy(),
      ctx({ iterationNumber: 2, estimatedNextIterationCostUsd: null }),
    );
    expect(d.reason).toBe('unknown_cost');
  });

  it('refuses re-approval over the cost cap', () => {
    const d = evaluateAutoApproval(
      gate('revision_approval', {}),
      policy({ maxAutoIterationCostUsd: 50 }),
      ctx({ iterationNumber: 2, estimatedNextIterationCostUsd: 80 }),
    );
    expect(d.reason).toBe('cost_cap');
  });
});

describe('evaluateAutoApproval — unsupported gate types and defaults', () => {
  it('refuses an unrecognized gate type', () => {
    const d = evaluateAutoApproval(gate('mystery_gate'), policy(), ctx());
    expect(d).toEqual({ approve: false, reason: 'unsupported_gate_type' });
  });

  it('DEFAULT_POLICY is manual and refuses everything', () => {
    expect(DEFAULT_POLICY.autonomyLevel).toBe('manual');
    const d = evaluateAutoApproval(tweakGate, DEFAULT_POLICY, ctx());
    expect(d.reason).toBe('manual_policy');
  });

  it('handles a null payload without throwing', () => {
    const d = evaluateAutoApproval(
      { gateType: 'iteration_continuation', payload: null },
      policy(),
      ctx(),
    );
    expect(d.approve).toBe(false);
  });
});
