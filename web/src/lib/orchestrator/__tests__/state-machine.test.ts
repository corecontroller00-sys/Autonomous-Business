import { describe, it, expect } from 'vitest';
import {
  evaluateTransition,
  type PipelineState,
  type IdeaContext,
} from '../state-machine';

function makeContext(overrides?: Partial<IdeaContext>): IdeaContext {
  return {
    iterationNumber: 1,
    cumulativeSpendUsd: 50,
    maxIterations: 5,
    budgetCapUsd: 500,
    timeBudgetDeadline: null,
    ...overrides,
  };
}

describe('evaluateTransition', () => {
  // ---- Happy-path transitions ----

  it('INGESTED + ingest_complete -> ANALYZED', () => {
    const result = evaluateTransition('INGESTED', 'ingest_complete', makeContext());
    expect(result.nextState).toBe('ANALYZED');
    expect(result.action).toBe('trigger_analyze');
    expect(result.approvalRequired).toBe(false);
  });

  it('ANALYZED + analyze_complete -> RESEARCHED', () => {
    const result = evaluateTransition('ANALYZED', 'analyze_complete', makeContext());
    expect(result.nextState).toBe('RESEARCHED');
    expect(result.action).toBe('trigger_research_workflow');
    expect(result.approvalRequired).toBe(false);
  });

  it('RESEARCHED + research_complete -> SYNTHESIZED', () => {
    const result = evaluateTransition('RESEARCHED', 'research_complete', makeContext());
    expect(result.nextState).toBe('SYNTHESIZED');
    expect(result.action).toBe('trigger_synthesize');
    expect(result.approvalRequired).toBe(false);
  });

  it('SYNTHESIZED + playbook_ready -> stays SYNTHESIZED (requires approval)', () => {
    const result = evaluateTransition('SYNTHESIZED', 'playbook_ready', makeContext());
    expect(result.nextState).toBe('SYNTHESIZED');
    expect(result.action).toBe('await_approval');
    expect(result.approvalRequired).toBe(true);
    expect(result.gateType).toBe('playbook_approval');
  });

  it('SYNTHESIZED + playbook_approved -> PLANNING', () => {
    const result = evaluateTransition('SYNTHESIZED', 'playbook_approved', makeContext());
    expect(result.nextState).toBe('PLANNING');
    expect(result.action).toBe('trigger_plan_revision');
    expect(result.approvalRequired).toBe(false);
  });

  // ---- PLANNING phase transitions ----

  it('PLANNING + revision_ready -> stays PLANNING (requires approval)', () => {
    const result = evaluateTransition('PLANNING', 'revision_ready', makeContext());
    expect(result.nextState).toBe('PLANNING');
    expect(result.action).toBe('await_approval');
    expect(result.approvalRequired).toBe(true);
    expect(result.gateType).toBe('revision_approval');
  });

  it('PLANNING + revision_approved -> EXECUTING', () => {
    const result = evaluateTransition('PLANNING', 'revision_approved', makeContext());
    expect(result.nextState).toBe('EXECUTING');
    expect(result.action).toBe('trigger_execute');
    expect(result.approvalRequired).toBe(false);
  });

  it('EXECUTING + execution_complete -> MONITORING', () => {
    const result = evaluateTransition('EXECUTING', 'execution_complete', makeContext());
    expect(result.nextState).toBe('MONITORING');
    expect(result.action).toBe('trigger_monitor');
    expect(result.approvalRequired).toBe(false);
  });

  it('MONITORING + monitoring_complete -> DIAGNOSED', () => {
    const result = evaluateTransition('MONITORING', 'monitoring_complete', makeContext());
    expect(result.nextState).toBe('DIAGNOSED');
    expect(result.action).toBe('trigger_diagnose');
    expect(result.approvalRequired).toBe(false);
  });

  it('MONITORING + extend_observation -> stays MONITORING', () => {
    const result = evaluateTransition('MONITORING', 'extend_observation', makeContext());
    expect(result.nextState).toBe('MONITORING');
    expect(result.action).toBe('extend_observation_window');
    expect(result.approvalRequired).toBe(false);
  });

  // ---- DIAGNOSED outcomes ----

  it('DIAGNOSED + tweak_approved -> SYNTHESIZED', () => {
    const result = evaluateTransition('DIAGNOSED', 'tweak_approved', makeContext());
    expect(result.nextState).toBe('SYNTHESIZED');
    expect(result.action).toBe('trigger_synthesize');
  });

  it('DIAGNOSED + pivot_approved -> SYNTHESIZED', () => {
    const result = evaluateTransition('DIAGNOSED', 'pivot_approved', makeContext());
    expect(result.nextState).toBe('SYNTHESIZED');
    expect(result.action).toBe('trigger_synthesize');
  });

  it('DIAGNOSED + research_recommended -> ANALYZED', () => {
    const result = evaluateTransition('DIAGNOSED', 'research_recommended', makeContext());
    expect(result.nextState).toBe('ANALYZED');
    expect(result.action).toBe('trigger_analyze');
  });

  it('DIAGNOSED + abandon_confirmed -> ABANDONED', () => {
    const result = evaluateTransition('DIAGNOSED', 'abandon_confirmed', makeContext());
    expect(result.nextState).toBe('ABANDONED');
    expect(result.action).toBe('finalize');
  });

  it('DIAGNOSED + success_confirmed -> SUCCEEDED', () => {
    const result = evaluateTransition('DIAGNOSED', 'success_confirmed', makeContext());
    expect(result.nextState).toBe('SUCCEEDED');
    expect(result.action).toBe('finalize');
  });

  // ---- Safety checks ----

  it('budget exceeded on tweak_approved -> ABANDONED', () => {
    const ctx = makeContext({ cumulativeSpendUsd: 600, budgetCapUsd: 500 });
    const result = evaluateTransition('DIAGNOSED', 'tweak_approved', ctx);
    expect(result.nextState).toBe('ABANDONED');
    expect(result.action).toBe('finalize');
    expect(result.reason).toContain('Budget cap exceeded');
  });

  it('budget exceeded on pivot_approved -> ABANDONED', () => {
    const ctx = makeContext({ cumulativeSpendUsd: 501, budgetCapUsd: 500 });
    const result = evaluateTransition('DIAGNOSED', 'pivot_approved', ctx);
    expect(result.nextState).toBe('ABANDONED');
    expect(result.reason).toContain('Budget cap exceeded');
  });

  it('iteration cap reached on tweak_approved -> ABANDONED', () => {
    const ctx = makeContext({ iterationNumber: 5, maxIterations: 5 });
    const result = evaluateTransition('DIAGNOSED', 'tweak_approved', ctx);
    expect(result.nextState).toBe('ABANDONED');
    expect(result.action).toBe('finalize');
    expect(result.reason).toContain('Iteration cap reached');
  });

  it('iteration cap reached on pivot_approved -> ABANDONED', () => {
    const ctx = makeContext({ iterationNumber: 10, maxIterations: 5 });
    const result = evaluateTransition('DIAGNOSED', 'pivot_approved', ctx);
    expect(result.nextState).toBe('ABANDONED');
    expect(result.reason).toContain('Iteration cap reached');
  });

  it('time budget exceeded -> ABANDONED from any non-terminal state', () => {
    const pastDeadline = new Date(Date.now() - 1000);
    const ctx = makeContext({ timeBudgetDeadline: pastDeadline });

    const nonTerminalStates: PipelineState[] = [
      'INGESTED',
      'ANALYZED',
      'RESEARCHED',
      'SYNTHESIZED',
      'PLANNING',
      'EXECUTING',
      'MONITORING',
      'DIAGNOSED',
    ];

    for (const state of nonTerminalStates) {
      const result = evaluateTransition(state, 'ingest_complete', ctx);
      expect(result.nextState).toBe('ABANDONED');
      expect(result.reason).toBe('Time budget exceeded');
    }
  });

  it('time budget does NOT abandon terminal states', () => {
    const pastDeadline = new Date(Date.now() - 1000);
    const ctx = makeContext({ timeBudgetDeadline: pastDeadline });

    // Terminal states should not be re-abandoned (they stay put via no-op)
    const terminalStates: PipelineState[] = ['SUCCEEDED', 'ABANDONED', 'ERRORED'];
    for (const state of terminalStates) {
      // The error trigger is special — always goes to ERRORED, but for non-error triggers
      // terminal states should no-op. Using a random non-applicable trigger.
      const result = evaluateTransition(state, 'ingest_complete', ctx);
      // Should stay in its terminal state (no-op), NOT go to ABANDONED
      expect(result.nextState).toBe(state);
      expect(result.action).toBe('no_op');
    }
  });

  // ---- Error trigger ----

  it('error trigger -> ERRORED from any state', () => {
    const allStates: PipelineState[] = [
      'INGESTED',
      'ANALYZED',
      'RESEARCHED',
      'SYNTHESIZED',
      'PLANNING',
      'EXECUTING',
      'MONITORING',
      'DIAGNOSED',
      'SUCCEEDED',
      'ABANDONED',
      'ERRORED',
    ];

    for (const state of allStates) {
      const result = evaluateTransition(state, 'error', makeContext());
      expect(result.nextState).toBe('ERRORED');
      expect(result.action).toBe('halt_pipeline');
    }
  });

  // ---- No-op / invalid transitions ----

  it('invalid trigger for current state -> stays in current state (no-op)', () => {
    const result = evaluateTransition('INGESTED', 'playbook_approved', makeContext());
    expect(result.nextState).toBe('INGESTED');
    expect(result.action).toBe('no_op');
    expect(result.approvalRequired).toBe(false);
  });

  it('terminal state SUCCEEDED ignores non-error triggers', () => {
    const result = evaluateTransition('SUCCEEDED', 'ingest_complete', makeContext());
    expect(result.nextState).toBe('SUCCEEDED');
    expect(result.action).toBe('no_op');
  });

  it('terminal state ABANDONED ignores non-error triggers', () => {
    const result = evaluateTransition('ABANDONED', 'tweak_approved', makeContext());
    expect(result.nextState).toBe('ABANDONED');
    expect(result.action).toBe('no_op');
  });

  // ---- Budget check is NOT triggered for non-iteration triggers ----

  it('budget exceeded does NOT block non-iteration transitions', () => {
    const ctx = makeContext({ cumulativeSpendUsd: 9999, budgetCapUsd: 100 });
    const result = evaluateTransition('INGESTED', 'ingest_complete', ctx);
    expect(result.nextState).toBe('ANALYZED');
    expect(result.action).toBe('trigger_analyze');
  });
});
