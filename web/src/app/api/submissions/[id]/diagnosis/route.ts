import { NextRequest } from 'next/server';
import { eq, asc } from 'drizzle-orm';
import { db } from '@/lib/db/connection';
import {
  submissions,
  diagnosisReports,
  hypotheses,
  changeRequests,
  gapAddendums,
} from '@/lib/db/schema';
import { apiError } from '@/lib/api/errors';

// ---------------------------------------------------------------------------
// GET /api/submissions/[id]/diagnosis — get all diagnosis reports for a submission
// ---------------------------------------------------------------------------
export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;

  // 1. Verify submission exists
  const [submission] = await db
    .select({ id: submissions.id })
    .from(submissions)
    .where(eq(submissions.id, id))
    .limit(1);

  if (!submission) return apiError('NOT_FOUND', 'Submission not found', 404);

  // 2. Fetch all diagnosis reports for this submission
  const reports = await db
    .select()
    .from(diagnosisReports)
    .where(eq(diagnosisReports.submissionId, id))
    .orderBy(asc(diagnosisReports.iterationNumber));

  if (reports.length === 0) {
    return Response.json([]);
  }

  // 3. Enrich each report with hypotheses, change requests, gap addendums
  const enrichedReports = await Promise.all(
    reports.map(async (report) => {
      const [hyps, crs, addendums] = await Promise.all([
        db
          .select()
          .from(hypotheses)
          .where(eq(hypotheses.diagnosisId, report.id)),
        db
          .select()
          .from(changeRequests)
          .where(eq(changeRequests.diagnosisId, report.id)),
        db
          .select()
          .from(gapAddendums)
          .where(eq(gapAddendums.diagnosisId, report.id)),
      ]);

      return {
        ...report,
        hypotheses: hyps,
        changeRequests: crs,
        gapAddendums: addendums,
      };
    }),
  );

  return Response.json(enrichedReports);
}
