import { db } from '@/lib/db/connection';
import {
  executionPlaybooks,
  executionLogs,
  budgetAuthorizations,
} from '@/lib/db/schema';
import { eq, sql } from 'drizzle-orm';

export interface BudgetCheckResult {
  authorized: boolean;
  reason?: string;
  remainingBudget: number;
  cumulativeSpend: number;
}

export async function checkBudget(
  playbookId: string,
  requestedAmount: number,
): Promise<BudgetCheckResult> {
  // 1. Get playbook budget cap
  const [playbook] = await db
    .select()
    .from(executionPlaybooks)
    .where(eq(executionPlaybooks.id, playbookId))
    .limit(1);

  if (!playbook) {
    return {
      authorized: false,
      reason: 'Playbook not found',
      remainingBudget: 0,
      cumulativeSpend: 0,
    };
  }

  const budgetCap = parseFloat(String(playbook.budgetCapUsd ?? '0'));

  // 2. Get cumulative spend from execution logs for this playbook
  const [spendResult] = await db
    .select({
      total: sql<string>`COALESCE(SUM(${executionLogs.totalSpendUsd}), 0)`,
    })
    .from(executionLogs)
    .where(eq(executionLogs.playbookId, playbookId));

  const cumulativeSpend = parseFloat(spendResult?.total ?? '0');
  const remainingBudget = budgetCap - cumulativeSpend;

  // 3. Check if requested amount fits
  if (requestedAmount > remainingBudget) {
    return {
      authorized: false,
      reason: `Requested $${requestedAmount} exceeds remaining budget of $${remainingBudget.toFixed(2)} (cap: $${budgetCap}, spent: $${cumulativeSpend.toFixed(2)})`,
      remainingBudget,
      cumulativeSpend,
    };
  }

  return { authorized: true, remainingBudget, cumulativeSpend };
}

export async function createBudgetAuthorization(
  playbookId: string,
  stepId: string | null,
  requestedAmount: number,
): Promise<string> {
  const [auth] = await db
    .insert(budgetAuthorizations)
    .values({
      playbookId,
      stepId,
      requestedAmountUsd: String(requestedAmount),
    })
    .returning();
  return auth.id;
}

export async function recordActualSpend(
  authorizationId: string,
  actualSpend: number,
): Promise<void> {
  await db
    .update(budgetAuthorizations)
    .set({ actualSpendUsd: String(actualSpend) })
    .where(eq(budgetAuthorizations.id, authorizationId));
}
