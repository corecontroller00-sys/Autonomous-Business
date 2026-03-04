import { NextRequest } from 'next/server';
import { eq, desc, count } from 'drizzle-orm';
import { db } from '@/lib/db/connection';
import {
  submissions,
  ideaModels,
  claimedProcessSteps,
  claimedMetrics,
  toolsMentioned,
  assumptions,
  categoryTags,
  gapReports,
  gaps,
} from '@/lib/db/schema';
import { apiError } from '@/lib/api/errors';

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;

  const [submission] = await db
    .select()
    .from(submissions)
    .where(eq(submissions.id, id))
    .limit(1);

  if (!submission) {
    return apiError('NOT_FOUND', 'Submission not found', 404);
  }

  // Fetch all idea models for this submission
  const ideas = await db
    .select()
    .from(ideaModels)
    .where(eq(ideaModels.submissionId, id))
    .orderBy(ideaModels.ideaNumber);

  // For each idea model, fetch all child records in parallel
  const ideasWithChildren = await Promise.all(
    ideas.map(async (idea) => {
      const [steps, metrics, tools, assump, tags] = await Promise.all([
        db
          .select()
          .from(claimedProcessSteps)
          .where(eq(claimedProcessSteps.ideaModelId, idea.id))
          .orderBy(claimedProcessSteps.stepNumber),
        db.select().from(claimedMetrics).where(eq(claimedMetrics.ideaModelId, idea.id)),
        db.select().from(toolsMentioned).where(eq(toolsMentioned.ideaModelId, idea.id)),
        db.select().from(assumptions).where(eq(assumptions.ideaModelId, idea.id)),
        db.select().from(categoryTags).where(eq(categoryTags.ideaModelId, idea.id)),
      ]);

      // Fetch latest gap report summary if analysis is completed
      let gapReportSummary = null;
      if (idea.analyzeStatus === 'completed') {
        const [latestReport] = await db
          .select()
          .from(gapReports)
          .where(eq(gapReports.ideaModelId, idea.id))
          .orderBy(desc(gapReports.iteration))
          .limit(1);

        if (latestReport) {
          const [gapCount] = await db
            .select({ count: count() })
            .from(gaps)
            .where(eq(gaps.gapReportId, latestReport.id));

          gapReportSummary = {
            gapReportId: latestReport.id,
            completenessScore: Number(latestReport.completenessScore),
            gapCount: gapCount?.count ?? 0,
            iteration: latestReport.iteration,
          };
        }
      }

      return {
        ...idea,
        claimedProcessSteps: steps,
        claimedMetrics: metrics,
        toolsMentioned: tools,
        assumptions: assump,
        categoryTags: tags,
        gapReportSummary,
      };
    }),
  );

  return Response.json({ ...submission, ideaModels: ideasWithChildren });
}
