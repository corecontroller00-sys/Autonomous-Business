import { NextRequest } from 'next/server';
import { eq, desc } from 'drizzle-orm';
import { db } from '@/lib/db/connection';
import { submissions, diagnosisReports } from '@/lib/db/schema';
import { apiError } from '@/lib/api/errors';
import { triggerIterateDecision } from '@/lib/orchestrator/iterate';

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;

  // Validate submission exists
  const [submission] = await db
    .select()
    .from(submissions)
    .where(eq(submissions.id, id))
    .limit(1);

  if (!submission) return apiError('NOT_FOUND', 'Submission not found', 404);

  if (submission.status !== 'diagnosed') {
    return apiError('INVALID_STATE', `Submission must be in 'diagnosed' state, currently: ${submission.status}`, 400);
  }

  // Get latest diagnosis report
  const [latestDiagnosis] = await db
    .select()
    .from(diagnosisReports)
    .where(eq(diagnosisReports.submissionId, id))
    .orderBy(desc(diagnosisReports.createdAt))
    .limit(1);

  if (!latestDiagnosis) {
    return apiError('NO_DIAGNOSIS', 'No diagnosis report found for this submission', 400);
  }

  const result = await triggerIterateDecision(id, latestDiagnosis.id);

  return Response.json({ ok: true, ...result });
}
