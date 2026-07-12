import { NextRequest } from 'next/server';
import { and, eq, isNull } from 'drizzle-orm';
import { db } from '@/lib/db/connection';
import { autonomyPolicies } from '@/lib/db/schema';
import { apiError } from '@/lib/api/errors';
import { logAudit } from '@/lib/audit/log';
import { DEFAULT_POLICY } from '@/lib/orchestrator/autonomy';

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

async function getGlobalRow() {
  const [row] = await db
    .select()
    .from(autonomyPolicies)
    .where(and(isNull(autonomyPolicies.submissionId), eq(autonomyPolicies.active, true)))
    .limit(1);
  return row ?? null;
}

// GET /api/autonomy — the global policy row
export async function GET() {
  const row = await getGlobalRow();
  if (row) return Response.json({ policy: serialize(row) });
  return Response.json({
    policy: {
      id: null,
      submissionId: null,
      autonomy_level: DEFAULT_POLICY.autonomyLevel,
      max_auto_iteration_cost_usd: DEFAULT_POLICY.maxAutoIterationCostUsd,
      min_budget_remaining_usd: DEFAULT_POLICY.minBudgetRemainingUsd,
      max_auto_approvals_per_day: DEFAULT_POLICY.maxAutoApprovalsPerDay,
      updatedAt: null,
    },
  });
}

// PUT /api/autonomy — upsert the global policy row
export async function PUT(req: NextRequest) {
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return apiError('INVALID_BODY', 'Request body must be valid JSON', 400);
  }

  const level = body.autonomy_level;
  if (level !== undefined && !LEVELS.includes(level as (typeof LEVELS)[number])) {
    return apiError('VALIDATION_ERROR', 'autonomy_level must be manual, semi, or full', 400);
  }

  const numeric = (key: string): string | undefined => {
    const v = body[key];
    if (v === undefined || v === null) return undefined;
    const n = Number(v);
    if (!Number.isFinite(n) || n < 0) {
      throw new Error(`${key} must be a non-negative number`);
    }
    return String(n);
  };

  let maxCost: string | undefined;
  let minRemaining: string | undefined;
  let maxPerDayRaw: unknown;
  try {
    maxCost = numeric('max_auto_iteration_cost_usd');
    minRemaining = numeric('min_budget_remaining_usd');
    maxPerDayRaw = body.max_auto_approvals_per_day;
    if (maxPerDayRaw !== undefined && maxPerDayRaw !== null) {
      const n = Number(maxPerDayRaw);
      if (!Number.isInteger(n) || n < 0) {
        throw new Error('max_auto_approvals_per_day must be a non-negative integer');
      }
    }
  } catch (err) {
    return apiError('VALIDATION_ERROR', err instanceof Error ? err.message : 'invalid', 400);
  }

  const updates: Partial<typeof autonomyPolicies.$inferInsert> = {
    updatedAt: new Date(),
  };
  if (level !== undefined) updates.autonomyLevel = level as (typeof LEVELS)[number];
  if (maxCost !== undefined) updates.maxAutoIterationCostUsd = maxCost;
  if (minRemaining !== undefined) updates.minBudgetRemainingUsd = minRemaining;
  if (maxPerDayRaw !== undefined && maxPerDayRaw !== null) {
    updates.maxAutoApprovalsPerDay = Number(maxPerDayRaw);
  }

  // Unique index on submission_id does not conflict on NULLs (Postgres NULLS
  // DISTINCT), so upsert manually: update the existing global row, else insert.
  const existing = await getGlobalRow();
  let row: typeof autonomyPolicies.$inferSelect;
  if (existing) {
    [row] = await db
      .update(autonomyPolicies)
      .set(updates)
      .where(eq(autonomyPolicies.id, existing.id))
      .returning();
  } else {
    [row] = await db
      .insert(autonomyPolicies)
      .values({ submissionId: null, ...updates })
      .returning();
  }

  await logAudit({
    eventType: 'autonomy_policy_changed',
    entityType: 'autonomy_policy',
    entityId: row.id,
    actor: 'user',
    oldValue: existing ? (serialize(existing) as Record<string, unknown>) : undefined,
    newValue: serialize(row) as unknown as Record<string, unknown>,
    metadata: { scope: 'global' },
  });

  return Response.json({ policy: serialize(row) });
}
