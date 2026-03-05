import { NextRequest } from 'next/server';
import { eq, desc, inArray } from 'drizzle-orm';
import { db } from '@/lib/db/connection';
import { submissions, executionPlaybooks, playbookSteps } from '@/lib/db/schema';
import { apiError } from '@/lib/api/errors';
import { logAudit } from '@/lib/audit/log';
import { triggerSynthesizeWorkflow } from '@/lib/n8n/trigger-synthesize';

// ---------------------------------------------------------------------------
// POST /api/submissions/[id]/synthesize — trigger synthesize workflow
// ---------------------------------------------------------------------------
export async function POST(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;

  // 1. Validate submission exists
  const [submission] = await db
    .select()
    .from(submissions)
    .where(eq(submissions.id, id))
    .limit(1);

  if (!submission) return apiError('NOT_FOUND', 'Submission not found', 404);

  // 2. Verify status is appropriate for synthesize
  if (submission.status !== 'researched' && submission.status !== 'approved') {
    return apiError(
      'INVALID_STATUS',
      `Submission status must be 'researched' or 'approved' to trigger synthesize, got '${submission.status}'`,
      400,
    );
  }

  // 3. Update status to 'processing'
  const oldStatus = submission.status;
  await db
    .update(submissions)
    .set({ status: 'processing' })
    .where(eq(submissions.id, id));

  // 4. Trigger synthesize workflow
  const triggered = await triggerSynthesizeWorkflow({ submissionId: id });

  // 5. If trigger fails, revert status
  if (!triggered) {
    await db
      .update(submissions)
      .set({ status: oldStatus })
      .where(eq(submissions.id, id));

    return apiError('TRIGGER_FAILED', 'Failed to trigger synthesize workflow', 502);
  }

  // 6. Log audit
  await logAudit({
    eventType: 'synthesize_triggered',
    entityType: 'submission',
    entityId: id,
    stage: 'synthesize',
    actor: 'user',
    oldValue: { status: oldStatus },
    newValue: { status: 'processing' },
  });

  return Response.json({ id, status: 'processing' });
}

// ---------------------------------------------------------------------------
// GET /api/submissions/[id]/synthesize — list all playbooks for this submission
// ---------------------------------------------------------------------------
export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;

  // 1. Validate submission exists
  const [submission] = await db
    .select({ id: submissions.id })
    .from(submissions)
    .where(eq(submissions.id, id))
    .limit(1);

  if (!submission) return apiError('NOT_FOUND', 'Submission not found', 404);

  // 2. Query executionPlaybooks for this submission, ordered by version desc
  const playbookRows = await db
    .select()
    .from(executionPlaybooks)
    .where(eq(executionPlaybooks.submissionId, id))
    .orderBy(desc(executionPlaybooks.version));

  if (playbookRows.length === 0) {
    return Response.json({ data: [] });
  }

  // 3. Fetch all steps for these playbooks in a single query
  const playbookIds = playbookRows.map((pb) => pb.id);
  const allSteps = await db
    .select()
    .from(playbookSteps)
    .where(inArray(playbookSteps.playbookId, playbookIds));

  // Group steps by playbookId
  const stepsByPlaybook = new Map<string, (typeof allSteps)[number][]>();
  for (const step of allSteps) {
    const arr = stepsByPlaybook.get(step.playbookId);
    if (arr) arr.push(step);
    else stepsByPlaybook.set(step.playbookId, [step]);
  }

  // 4. Assemble and return
  const data = playbookRows.map((pb) => ({
    ...pb,
    steps: (stepsByPlaybook.get(pb.id) ?? []).sort(
      (a, b) => a.stepNumber - b.stepNumber,
    ),
  }));

  return Response.json({ data });
}
