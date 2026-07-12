import { NextRequest } from 'next/server';
import { eq, asc } from 'drizzle-orm';
import { db } from '@/lib/db/connection';
import { executionPlaybooks, playbookSteps } from '@/lib/db/schema';
import { apiError } from '@/lib/api/errors';

// ---------------------------------------------------------------------------
// GET /api/playbooks/[id] — fetch a specific playbook with its steps
// ---------------------------------------------------------------------------
export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;

  // 1. Query playbook
  const [playbook] = await db
    .select()
    .from(executionPlaybooks)
    .where(eq(executionPlaybooks.id, id))
    .limit(1);

  if (!playbook) return apiError('NOT_FOUND', 'Playbook not found', 404);

  // 2. Fetch steps ordered by stepNumber
  const steps = await db
    .select()
    .from(playbookSteps)
    .where(eq(playbookSteps.playbookId, id))
    .orderBy(asc(playbookSteps.stepNumber));

  // 3. Return assembled playbook
  return Response.json({ ...playbook, steps });
}
