import { NextRequest } from 'next/server';
import { eq } from 'drizzle-orm';
import { db } from '@/lib/db/connection';
import { budgetAuthorizations } from '@/lib/db/schema';
import { apiError } from '@/lib/api/errors';
import { logAudit } from '@/lib/audit/log';

// ---------------------------------------------------------------------------
// POST /api/budget-authorizations/[id]/deny — deny a budget authorization
// ---------------------------------------------------------------------------
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;

  // 1. Parse optional reason from body
  let reason: string | undefined;
  try {
    const body = await req.json();
    if (body?.reason && typeof body.reason === 'string') {
      reason = body.reason;
    }
  } catch {
    // No body or invalid JSON — proceed without reason
  }

  // 2. Fetch authorization
  const [auth] = await db
    .select()
    .from(budgetAuthorizations)
    .where(eq(budgetAuthorizations.id, id))
    .limit(1);

  if (!auth) return apiError('NOT_FOUND', 'Budget authorization not found', 404);

  // 3. Verify not yet responded
  if (auth.authorized !== null) {
    return apiError(
      'ALREADY_RESPONDED',
      `Budget authorization has already been ${auth.authorized ? 'approved' : 'denied'}`,
      409,
    );
  }

  // 4. Deny
  await db
    .update(budgetAuthorizations)
    .set({
      authorized: false,
      authorizedBy: 'human',
      respondedAt: new Date(),
    })
    .where(eq(budgetAuthorizations.id, id));

  // 5. Log audit with reason
  await logAudit({
    eventType: 'budget_denied',
    entityType: 'budget_authorization',
    entityId: id,
    stage: 'execute',
    actor: 'human',
    oldValue: { authorized: null },
    newValue: { authorized: false },
    metadata: {
      playbookId: auth.playbookId,
      stepId: auth.stepId,
      requestedAmountUsd: auth.requestedAmountUsd,
      reason,
    },
  });

  return Response.json({ id, authorized: false });
}
