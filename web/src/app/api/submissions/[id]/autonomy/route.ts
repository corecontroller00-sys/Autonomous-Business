import { NextRequest } from 'next/server';
import { eq } from 'drizzle-orm';
import { db } from '@/lib/db/connection';
import { autonomyPolicies, submissions } from '@/lib/db/schema';
import { apiError } from '@/lib/api/errors';
import { logAudit } from '@/lib/audit/log';
import { getEffectivePolicy } from '@/lib/orchestrator/autonomy';

const LEVELS = ['manual', 'semi', 'full'] as const;

function serialize(row: typeof autonomyPolicies.$inferSelect) {
  return {
    id: row.id,
    submissionId: row.submissionId,
    autonomy_level: row.autonomyLevel,
    max_auto_iteration_cost_usd: Number(row.maxAutoIterationCostUsd ?? 50),
    min_budget_remaining_usd: Number(row.minBudgetRemainingUsd ?? 25),
    max_auto_approvals_per_day: row.maxAutoApprovalsPerDay,
    updatedAt: row.updatedAt,
  };
}

// GET /api/submissions/[id]/autonomy — override row (if any) + effective policy
export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;

  const [override] = await db
    .select()
    .from(autonomyPolicies)
    .where(eq(autonomyPolicies.submissionId, id))
    .limit(1);

  const effective = await getEffectivePolicy(id);

  return Response.json({
    override: override ? serialize(override) : null,
    effective,
  });
}

// PUT /api/submissions/[id]/autonomy — upsert override; {autonomy_level: null} deletes it
export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;

  const [submission] = await db
    .select({ id: submissions.id })
    .from(submissions)
    .where(eq(submissions.id, id))
    .limit(1);
  if (!submission) return apiError('NOT_FOUND', 'Submission not found', 404);

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return apiError('INVALID_BODY', 'Request body must be valid JSON', 400);
  }

  // Explicit null level → remove the override (fall back to global policy)
  if (body.autonomy_level === null) {
    const deleted = await db
      .delete(autonomyPolicies)
      .where(eq(autonomyPolicies.submissionId, id))
      .returning({ id: autonomyPolicies.id });

    if (deleted.length > 0) {
      await logAudit({
        eventType: 'autonomy_policy_changed',
        entityType: 'autonomy_policy',
        entityId: deleted[0].id,
        actor: 'user',
        newValue: { deleted: true },
        metadata: { scope: 'submission', submissionId: id },
      });
    }

    return Response.json({ override: null, effective: await getEffectivePolicy(id) });
  }

  const level = body.autonomy_level;
  if (!LEVELS.includes(level as (typeof LEVELS)[number])) {
    return apiError(
      'VALIDATION_ERROR',
      'autonomy_level must be manual, semi, full, or null to remove the override',
      400,
    );
  }

  const values: typeof autonomyPolicies.$inferInsert = {
    submissionId: id,
    autonomyLevel: level as (typeof LEVELS)[number],
    updatedAt: new Date(),
    active: true,
  };
  for (const [bodyKey, col] of [
    ['max_auto_iteration_cost_usd', 'maxAutoIterationCostUsd'],
    ['min_budget_remaining_usd', 'minBudgetRemainingUsd'],
  ] as const) {
    const v = body[bodyKey];
    if (v !== undefined && v !== null) {
      const n = Number(v);
      if (!Number.isFinite(n) || n < 0) {
        return apiError('VALIDATION_ERROR', `${bodyKey} must be a non-negative number`, 400);
      }
      values[col] = String(n);
    }
  }
  if (body.max_auto_approvals_per_day !== undefined && body.max_auto_approvals_per_day !== null) {
    const n = Number(body.max_auto_approvals_per_day);
    if (!Number.isInteger(n) || n < 0) {
      return apiError(
        'VALIDATION_ERROR',
        'max_auto_approvals_per_day must be a non-negative integer',
        400,
      );
    }
    values.maxAutoApprovalsPerDay = n;
  }

  const [row] = await db
    .insert(autonomyPolicies)
    .values(values)
    .onConflictDoUpdate({
      target: autonomyPolicies.submissionId,
      set: { ...values },
    })
    .returning();

  await logAudit({
    eventType: 'autonomy_policy_changed',
    entityType: 'autonomy_policy',
    entityId: row.id,
    actor: 'user',
    newValue: serialize(row) as unknown as Record<string, unknown>,
    metadata: { scope: 'submission', submissionId: id },
  });

  return Response.json({ override: serialize(row), effective: await getEffectivePolicy(id) });
}
