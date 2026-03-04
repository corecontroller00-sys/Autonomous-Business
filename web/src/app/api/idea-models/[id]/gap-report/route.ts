import { NextRequest } from 'next/server';
import { eq, desc, asc, inArray } from 'drizzle-orm';
import { db } from '@/lib/db/connection';
import { ideaModels, gapReports, gaps, gapDependencies } from '@/lib/db/schema';
import { apiError } from '@/lib/api/errors';

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;

  // 1. Verify idea model exists
  const [ideaModel] = await db
    .select({ id: ideaModels.id })
    .from(ideaModels)
    .where(eq(ideaModels.id, id))
    .limit(1);

  if (!ideaModel) return apiError('NOT_FOUND', 'Idea model not found', 404);

  // 2. Fetch latest gap report (highest iteration)
  const [report] = await db
    .select()
    .from(gapReports)
    .where(eq(gapReports.ideaModelId, id))
    .orderBy(desc(gapReports.iteration))
    .limit(1);

  if (!report) {
    return apiError('NOT_FOUND', 'No gap report found for this idea model', 404);
  }

  // 3. Fetch all gaps sorted by severity DESC
  const reportGaps = await db
    .select()
    .from(gaps)
    .where(eq(gaps.gapReportId, report.id))
    .orderBy(desc(gaps.severity), asc(gaps.stage));

  // 4. Fetch dependencies for all gaps
  const gapIds = reportGaps.map((g) => g.id);
  const dependencies = gapIds.length > 0
    ? await db
        .select()
        .from(gapDependencies)
        .where(inArray(gapDependencies.gapId, gapIds))
    : [];

  // Build dependency map: gapId -> dependsOnGapId[]
  const depMap = new Map<string, string[]>();
  for (const dep of dependencies) {
    const existing = depMap.get(dep.gapId) ?? [];
    existing.push(dep.dependsOnGapId);
    depMap.set(dep.gapId, existing);
  }

  // 5. Compose response
  return Response.json({
    id: report.id,
    ideaModelId: report.ideaModelId,
    frameworkVariant: report.frameworkVariant,
    completenessScore: Number(report.completenessScore),
    iteration: report.iteration,
    analysisNotes: report.analysisNotes,
    createdAt: report.createdAt,
    updatedAt: report.updatedAt,
    gaps: reportGaps.map((g) => ({
      id: g.id,
      stage: g.stage,
      description: g.description,
      severity: g.severity,
      researchability: g.researchability,
      status: g.status,
      addedBy: g.addedBy,
      addedAt: g.addedAt,
      dependencies: depMap.get(g.id) ?? [],
    })),
    summary: {
      total: reportGaps.length,
      blocking: reportGaps.filter((g) => g.severity === 5).length,
      critical: reportGaps.filter((g) => g.severity === 4).length,
      degrading: reportGaps.filter((g) => g.severity === 3).length,
      suboptimal: reportGaps.filter((g) => g.severity === 2).length,
      cosmetic: reportGaps.filter((g) => g.severity === 1).length,
    },
  });
}
