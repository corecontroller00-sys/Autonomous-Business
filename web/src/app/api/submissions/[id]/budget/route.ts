import { NextRequest } from 'next/server';
import { eq, sql, desc } from 'drizzle-orm';
import { db } from '@/lib/db/connection';
import {
  submissions,
  executionPlaybooks,
  executionLogs,
  budgetAuthorizations,
} from '@/lib/db/schema';
import { apiError } from '@/lib/api/errors';

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;

  const [submission] = await db
    .select()
    .from(submissions)
    .where(eq(submissions.id, id))
    .limit(1);

  if (!submission) return apiError('NOT_FOUND', 'Submission not found', 404);

  // Get latest playbook for budget cap
  const playbooks = await db
    .select({
      id: executionPlaybooks.id,
      version: executionPlaybooks.version,
      budgetCapUsd: executionPlaybooks.budgetCapUsd,
      status: executionPlaybooks.status,
    })
    .from(executionPlaybooks)
    .where(eq(executionPlaybooks.submissionId, id));

  // Get execution logs for total spend
  const [spendResult] = await db
    .select({
      totalSpend: sql<string>`COALESCE(SUM(${executionLogs.totalSpendUsd}), '0')`,
      totalIterations: sql<number>`COUNT(*)`,
    })
    .from(executionLogs)
    .innerJoin(executionPlaybooks, eq(executionLogs.playbookId, executionPlaybooks.id))
    .where(eq(executionPlaybooks.submissionId, id));

  // Get recent budget authorizations
  const authorizations = await db
    .select()
    .from(budgetAuthorizations)
    .innerJoin(executionPlaybooks, eq(budgetAuthorizations.playbookId, executionPlaybooks.id))
    .where(eq(executionPlaybooks.submissionId, id));

  const latestPlaybook = playbooks.sort((a, b) => b.version - a.version)[0];

  return Response.json({
    submissionId: id,
    budgetCapUsd: latestPlaybook?.budgetCapUsd ? Number(latestPlaybook.budgetCapUsd) : null,
    totalSpendUsd: Number(spendResult?.totalSpend ?? 0),
    totalIterations: Number(spendResult?.totalIterations ?? 0),
    remainingBudgetUsd: latestPlaybook?.budgetCapUsd
      ? Number(latestPlaybook.budgetCapUsd) - Number(spendResult?.totalSpend ?? 0)
      : null,
    authorizations: authorizations.map((a) => ({
      id: a.budget_authorizations.id,
      requestedAmountUsd: Number(a.budget_authorizations.requestedAmountUsd),
      authorized: a.budget_authorizations.authorized,
      actualSpendUsd: a.budget_authorizations.actualSpendUsd ? Number(a.budget_authorizations.actualSpendUsd) : null,
      requestedAt: a.budget_authorizations.requestedAt,
      respondedAt: a.budget_authorizations.respondedAt,
    })),
  });
}
