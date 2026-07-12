// Autonomy policy — decides whether the autopilot may auto-approve a gate.
//
// evaluateAutoApproval is a PURE function (no DB access): the autopilot
// assembles an ApprovalContext via buildApprovalContext and the decision
// logic is exhaustively unit-testable.

import { and, desc, eq, gte, isNull, sql } from 'drizzle-orm';
import { db } from '@/lib/db/connection';
import {
  autonomyPolicies,
  auditLog,
  executionPlaybooks,
  playbookSteps,
  type ApprovalGate,
} from '@/lib/db/schema';
import { getIdeaContext } from '@/lib/orchestrator/transitions';
import { detectOscillation } from '@/lib/diagnose/regression';
import { isAutopilotPaused } from '@/lib/scheduler/settings';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type AutonomyLevel = 'manual' | 'semi' | 'full';

export interface EffectivePolicy {
  autonomyLevel: AutonomyLevel;
  maxAutoIterationCostUsd: number;
  minBudgetRemainingUsd: number;
  maxAutoApprovalsPerDay: number;
  /** Where the policy came from (observability only). */
  source: 'submission' | 'global' | 'default';
}

/** Hardcoded fallback when no policy row exists at all. */
export const DEFAULT_POLICY: EffectivePolicy = {
  autonomyLevel: 'manual',
  maxAutoIterationCostUsd: 50,
  minBudgetRemainingUsd: 25,
  maxAutoApprovalsPerDay: 10,
  source: 'default',
};

export interface ApprovalContext {
  iterationNumber: number;
  cumulativeSpendUsd: number;
  budgetCapUsd: number;
  maxIterations: number;
  /** SUM of the latest playbook's step cost estimates; null = unknown. */
  estimatedNextIterationCostUsd: number | null;
  oscillationDetected: boolean;
  autoApprovalsToday: number;
  paused: boolean;
  /** Budget cap of the last APPROVED playbook (null/undefined = unknown). */
  previousBudgetCapUsd?: number | null;
}

export interface AutoApprovalDecision {
  approve: boolean;
  reason: string;
}

/** Minimal gate shape the pure evaluator needs. */
export interface GateForEvaluation {
  gateType: string;
  payload: Record<string, unknown> | null;
}

// ---------------------------------------------------------------------------
// Pure decision function
// ---------------------------------------------------------------------------

/** Gate types that are NEVER auto-approved, at any autonomy level. */
const NEVER_AUTO_APPROVED = new Set([
  'abandon_confirmation', // covers success confirmation too
  'budget_authorization',
  'threshold_extension',
]);

function refuse(reason: string): AutoApprovalDecision {
  return { approve: false, reason };
}

/**
 * Decide whether the autopilot may approve this gate.
 * Rules are evaluated in order; the first refusal wins.
 */
export function evaluateAutoApproval(
  gate: GateForEvaluation,
  policy: EffectivePolicy,
  ctx: ApprovalContext,
): AutoApprovalDecision {
  // 1. Kill switch
  if (ctx.paused) return refuse('kill_switch');

  // 2. Gate types that always require a human
  if (NEVER_AUTO_APPROVED.has(gate.gateType)) return refuse('never_auto_approved');

  // 3. Manual policy: autopilot approves nothing
  if (policy.autonomyLevel === 'manual') return refuse('manual_policy');

  // 4. Daily rate limit
  if (ctx.autoApprovalsToday >= policy.maxAutoApprovalsPerDay) return refuse('rate_limit');

  // 5. Oscillation: a human must break the loop
  if (ctx.oscillationDetected) return refuse('oscillation');

  // 6. Budget floor
  const budgetRemaining = ctx.budgetCapUsd - ctx.cumulativeSpendUsd;
  if (budgetRemaining < policy.minBudgetRemainingUsd) return refuse('budget_floor');

  const payload = gate.payload ?? {};

  // 7. Iteration continuation (tweak at semi/full, pivot at full only)
  if (gate.gateType === 'iteration_continuation') {
    const recommendation = payload.recommendation as string | undefined;

    if (recommendation === 'pivot') {
      if (policy.autonomyLevel !== 'full') return refuse('pivot_requires_full');
    } else if (recommendation !== 'tweak') {
      // Unknown/missing recommendation → conservative refusal
      return refuse('unsupported_recommendation');
    }

    if (ctx.iterationNumber + 1 > ctx.maxIterations) return refuse('iteration_cap');

    // Unknown cost is refused at every level (conservative)
    if (ctx.estimatedNextIterationCostUsd == null) return refuse('unknown_cost');
    if (ctx.estimatedNextIterationCostUsd > policy.maxAutoIterationCostUsd) {
      return refuse('cost_cap');
    }

    return { approve: true, reason: `auto_approved_${recommendation}_within_caps` };
  }

  // 8. Playbook / revision re-approvals (iteration >= 2 only)
  if (gate.gateType === 'playbook_approval' || gate.gateType === 'revision_approval') {
    if (ctx.iterationNumber < 2) return refuse('first_cycle_requires_human');

    // Budget cap must not grow past the last approved playbook's cap
    const candidateCap =
      typeof payload.budgetCapUsd === 'number'
        ? (payload.budgetCapUsd as number)
        : ctx.budgetCapUsd;
    if (
      ctx.previousBudgetCapUsd != null &&
      candidateCap > ctx.previousBudgetCapUsd
    ) {
      return refuse('budget_cap_increase');
    }

    if (ctx.estimatedNextIterationCostUsd == null) return refuse('unknown_cost');
    if (ctx.estimatedNextIterationCostUsd > policy.maxAutoIterationCostUsd) {
      return refuse('cost_cap');
    }

    return { approve: true, reason: `auto_approved_${gate.gateType}_reapproval` };
  }

  // 9. Anything else
  return refuse('unsupported_gate_type');
}

// ---------------------------------------------------------------------------
// DB helpers
// ---------------------------------------------------------------------------

function toNumber(v: unknown, fallback: number): number {
  if (v == null) return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

/**
 * Effective policy resolution: per-submission active row → global row
 * (submission_id IS NULL) → hardcoded manual defaults.
 */
export async function getEffectivePolicy(submissionId: string): Promise<EffectivePolicy> {
  const [override] = await db
    .select()
    .from(autonomyPolicies)
    .where(
      and(
        eq(autonomyPolicies.submissionId, submissionId),
        eq(autonomyPolicies.active, true),
      ),
    )
    .limit(1);

  if (override) {
    return {
      autonomyLevel: override.autonomyLevel,
      maxAutoIterationCostUsd: toNumber(override.maxAutoIterationCostUsd, 50),
      minBudgetRemainingUsd: toNumber(override.minBudgetRemainingUsd, 25),
      maxAutoApprovalsPerDay: override.maxAutoApprovalsPerDay,
      source: 'submission',
    };
  }

  const [global] = await db
    .select()
    .from(autonomyPolicies)
    .where(and(isNull(autonomyPolicies.submissionId), eq(autonomyPolicies.active, true)))
    .limit(1);

  if (global) {
    return {
      autonomyLevel: global.autonomyLevel,
      maxAutoIterationCostUsd: toNumber(global.maxAutoIterationCostUsd, 50),
      minBudgetRemainingUsd: toNumber(global.minBudgetRemainingUsd, 25),
      maxAutoApprovalsPerDay: global.maxAutoApprovalsPerDay,
      source: 'global',
    };
  }

  return DEFAULT_POLICY;
}

/**
 * Assemble the full ApprovalContext for a gate from the database.
 */
export async function buildApprovalContext(
  gate: Pick<ApprovalGate, 'submissionId'>,
): Promise<ApprovalContext> {
  const submissionId = gate.submissionId;

  const [ideaCtx, oscillation, paused] = await Promise.all([
    getIdeaContext(submissionId),
    detectOscillation(submissionId),
    isAutopilotPaused(),
  ]);

  // Estimated next-iteration cost = SUM of the latest playbook's step costs
  let estimatedNextIterationCostUsd: number | null = null;
  const [latestPlaybook] = await db
    .select({ id: executionPlaybooks.id })
    .from(executionPlaybooks)
    .where(eq(executionPlaybooks.submissionId, submissionId))
    .orderBy(desc(executionPlaybooks.createdAt))
    .limit(1);

  if (latestPlaybook) {
    const [row] = await db
      .select({
        total: sql<string | null>`SUM(${playbookSteps.estimatedCostUsd})`,
      })
      .from(playbookSteps)
      .where(eq(playbookSteps.playbookId, latestPlaybook.id));
    if (row?.total != null) {
      estimatedNextIterationCostUsd = Number(row.total);
    }
  }

  // Auto-approvals today (audit_log, actor=autopilot, this submission)
  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);
  const [approvalsRow] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(auditLog)
    .where(
      and(
        eq(auditLog.actor, 'autopilot'),
        eq(auditLog.eventType, 'autopilot_gate_approved'),
        gte(auditLog.createdAt, todayStart),
        sql`${auditLog.metadata}->>'submissionId' = ${submissionId}`,
      ),
    );

  // Budget cap of the last APPROVED playbook
  const [lastApproved] = await db
    .select({ budgetCapUsd: executionPlaybooks.budgetCapUsd })
    .from(executionPlaybooks)
    .where(
      and(
        eq(executionPlaybooks.submissionId, submissionId),
        eq(executionPlaybooks.status, 'approved'),
      ),
    )
    .orderBy(desc(executionPlaybooks.approvedAt))
    .limit(1);

  return {
    iterationNumber: ideaCtx.iterationNumber,
    cumulativeSpendUsd: ideaCtx.cumulativeSpendUsd,
    budgetCapUsd: ideaCtx.budgetCapUsd,
    maxIterations: ideaCtx.maxIterations,
    estimatedNextIterationCostUsd,
    oscillationDetected: oscillation.oscillationDetected,
    autoApprovalsToday: approvalsRow?.count ?? 0,
    paused,
    previousBudgetCapUsd:
      lastApproved?.budgetCapUsd != null ? Number(lastApproved.budgetCapUsd) : null,
  };
}
