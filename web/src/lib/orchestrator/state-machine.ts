// Orchestrator State Machine — Pure deterministic function (NO DB access)

export type PipelineState =
  | 'INGESTED'
  | 'ANALYZED'
  | 'RESEARCHED'
  | 'SYNTHESIZED'
  | 'PLANNING'
  | 'EXECUTING'
  | 'MONITORING'
  | 'DIAGNOSED'
  | 'SUCCEEDED'
  | 'ABANDONED'
  | 'ERRORED';

export type TransitionTrigger =
  | 'submission_created'
  | 'ingest_complete'
  | 'analyze_complete'
  | 'research_complete'
  | 'synthesize_complete'
  | 'playbook_ready'
  | 'playbook_approved'
  | 'revision_ready'
  | 'revision_approved'
  | 'revision_auto_approved'
  | 'execution_complete'
  | 'monitoring_complete'
  | 'diagnosis_complete'
  | 'tweak_approved'
  | 'pivot_approved'
  | 'research_recommended'
  | 'abandon_confirmed'
  | 'success_confirmed'
  | 'extend_observation'
  | 'error';

export interface IdeaContext {
  iterationNumber: number;
  cumulativeSpendUsd: number;
  maxIterations: number;
  budgetCapUsd: number;
  timeBudgetDeadline: Date | null;
}

export interface TransitionResult {
  nextState: PipelineState;
  action: string;
  approvalRequired: boolean;
  gateType?: string;
  reason?: string;
}

const TERMINAL_STATES: ReadonlySet<PipelineState> = new Set([
  'SUCCEEDED',
  'ABANDONED',
  'ERRORED',
]);

/**
 * Pure deterministic state-machine evaluator.
 * Given the current state, a trigger, and context about the idea,
 * returns the next state, action to take, and whether approval is needed.
 */
export function evaluateTransition(
  currentState: PipelineState,
  trigger: TransitionTrigger,
  context: IdeaContext,
): TransitionResult {
  // 1. Error from any state → ERRORED
  if (trigger === 'error') {
    return {
      nextState: 'ERRORED',
      action: 'halt_pipeline',
      approvalRequired: false,
      reason: 'Pipeline error encountered',
    };
  }

  // 2. Time budget: if deadline passed and not in a terminal state → ABANDONED
  if (
    context.timeBudgetDeadline &&
    new Date() > context.timeBudgetDeadline &&
    !TERMINAL_STATES.has(currentState)
  ) {
    return {
      nextState: 'ABANDONED',
      action: 'finalize',
      approvalRequired: false,
      reason: 'Time budget exceeded',
    };
  }

  // 3. Budget/iteration guards for iteration-triggering transitions
  if (trigger === 'tweak_approved' || trigger === 'pivot_approved') {
    if (context.cumulativeSpendUsd > context.budgetCapUsd) {
      return {
        nextState: 'ABANDONED',
        action: 'finalize',
        approvalRequired: false,
        reason: `Budget cap exceeded: $${context.cumulativeSpendUsd} > $${context.budgetCapUsd}`,
      };
    }
    if (context.iterationNumber >= context.maxIterations) {
      return {
        nextState: 'ABANDONED',
        action: 'finalize',
        approvalRequired: false,
        reason: `Iteration cap reached: ${context.iterationNumber} >= ${context.maxIterations}`,
      };
    }
  }

  // 4. State-specific transitions
  switch (currentState) {
    case 'INGESTED':
      if (trigger === 'ingest_complete') {
        return {
          nextState: 'ANALYZED',
          action: 'trigger_analyze',
          approvalRequired: false,
        };
      }
      break;

    case 'ANALYZED':
      if (trigger === 'analyze_complete') {
        return {
          nextState: 'RESEARCHED',
          action: 'trigger_research_workflow',
          approvalRequired: false,
        };
      }
      break;

    case 'RESEARCHED':
      if (trigger === 'research_complete') {
        return {
          nextState: 'SYNTHESIZED',
          action: 'trigger_synthesize',
          approvalRequired: false,
        };
      }
      break;

    case 'SYNTHESIZED':
      if (trigger === 'playbook_ready') {
        return {
          nextState: 'SYNTHESIZED',
          action: 'await_approval',
          approvalRequired: true,
          gateType: 'playbook_approval',
        };
      }
      if (trigger === 'playbook_approved') {
        return {
          nextState: 'PLANNING',
          action: 'trigger_plan_revision',
          approvalRequired: false,
        };
      }
      break;

    case 'PLANNING':
      if (trigger === 'revision_ready') {
        return {
          nextState: 'PLANNING',
          action: 'await_approval',
          approvalRequired: true,
          gateType: 'revision_approval',
        };
      }
      if (trigger === 'revision_approved') {
        return {
          nextState: 'EXECUTING',
          action: 'trigger_execute',
          approvalRequired: false,
        };
      }
      break;

    case 'EXECUTING':
      if (trigger === 'execution_complete') {
        return {
          nextState: 'MONITORING',
          action: 'trigger_monitor',
          approvalRequired: false,
        };
      }
      break;

    case 'MONITORING':
      if (trigger === 'monitoring_complete') {
        return {
          nextState: 'DIAGNOSED',
          action: 'trigger_diagnose',
          approvalRequired: false,
        };
      }
      if (trigger === 'extend_observation') {
        return {
          nextState: 'MONITORING',
          action: 'extend_observation_window',
          approvalRequired: false,
        };
      }
      break;

    case 'DIAGNOSED':
      if (trigger === 'tweak_approved') {
        return {
          nextState: 'SYNTHESIZED',
          action: 'trigger_synthesize',
          approvalRequired: false,
        };
      }
      if (trigger === 'pivot_approved') {
        return {
          nextState: 'SYNTHESIZED',
          action: 'trigger_synthesize',
          approvalRequired: false,
        };
      }
      if (trigger === 'research_recommended') {
        return {
          nextState: 'ANALYZED',
          action: 'trigger_analyze',
          approvalRequired: false,
        };
      }
      if (trigger === 'abandon_confirmed') {
        return {
          nextState: 'ABANDONED',
          action: 'finalize',
          approvalRequired: false,
        };
      }
      if (trigger === 'success_confirmed') {
        return {
          nextState: 'SUCCEEDED',
          action: 'finalize',
          approvalRequired: false,
        };
      }
      break;

    // Terminal states: no transitions out
    case 'SUCCEEDED':
    case 'ABANDONED':
    case 'ERRORED':
      break;
  }

  // 5. Default: no-op — stay in current state
  return {
    nextState: currentState,
    action: 'no_op',
    approvalRequired: false,
  };
}
