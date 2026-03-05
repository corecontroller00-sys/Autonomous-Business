import { NextRequest } from 'next/server';
import { eq, and, ne, inArray } from 'drizzle-orm';
import { db } from '@/lib/db/connection';
import {
  submissions,
  ideaModels,
  gapReports,
  gaps,
  researchDossiers,
  researchSources,
  sourceConflicts,
} from '@/lib/db/schema';
import { apiError } from '@/lib/api/errors';
import { logAudit } from '@/lib/audit/log';
import { triggerResearchWorkflow } from '@/lib/n8n/trigger-research';

// ---------------------------------------------------------------------------
// POST /api/submissions/[id]/research — trigger research for open gaps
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

  // 2. Find all open, researchable gaps for this submission's idea models
  const ideaModelRows = await db
    .select({ id: ideaModels.id })
    .from(ideaModels)
    .where(eq(ideaModels.submissionId, id));

  const ideaModelIds = ideaModelRows.map((im) => im.id);

  if (ideaModelIds.length === 0) {
    return apiError('NO_IDEA_MODELS', 'No idea models found for this submission', 404);
  }

  const openGaps = await db
    .select({
      id: gaps.id,
      stage: gaps.stage,
      description: gaps.description,
      severity: gaps.severity,
      researchability: gaps.researchability,
    })
    .from(gaps)
    .innerJoin(gapReports, eq(gaps.gapReportId, gapReports.id))
    .where(
      and(
        inArray(gapReports.ideaModelId, ideaModelIds),
        eq(gaps.status, 'open'),
        ne(gaps.researchability, 'experiment_only'),
      ),
    );

  // 3. If no open gaps, return error
  if (openGaps.length === 0) {
    return apiError('NO_GAPS', 'No open, researchable gaps found for this submission', 400);
  }

  // 4. Update submission status to 'processing'
  const oldStatus = submission.status;
  await db
    .update(submissions)
    .set({ status: 'processing' })
    .where(eq(submissions.id, id));

  // 5. Call triggerResearchWorkflow
  const triggered = await triggerResearchWorkflow({
    submissionId: id,
    gaps: openGaps,
  });

  // 6. If trigger fails, revert status
  if (!triggered) {
    await db
      .update(submissions)
      .set({ status: oldStatus })
      .where(eq(submissions.id, id));

    return apiError('TRIGGER_FAILED', 'Failed to trigger research workflow', 502);
  }

  // 7. Log audit
  await logAudit({
    eventType: 'research_triggered',
    entityType: 'submission',
    entityId: id,
    stage: 'research',
    actor: 'user',
    oldValue: { status: oldStatus },
    newValue: { status: 'processing' },
    metadata: { gapCount: openGaps.length },
  });

  return Response.json({ id, status: 'processing', gapCount: openGaps.length });
}

// ---------------------------------------------------------------------------
// GET /api/submissions/[id]/research — return research dossiers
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

  // 2. Query researchDossiers joined with gaps for this submission's idea models
  const ideaModelRows = await db
    .select({ id: ideaModels.id })
    .from(ideaModels)
    .where(eq(ideaModels.submissionId, id));

  const ideaModelIds = ideaModelRows.map((im) => im.id);

  if (ideaModelIds.length === 0) {
    return Response.json({ data: [] });
  }

  // Get all gap IDs for this submission's idea models
  const gapRows = await db
    .select({ id: gaps.id })
    .from(gaps)
    .innerJoin(gapReports, eq(gaps.gapReportId, gapReports.id))
    .where(inArray(gapReports.ideaModelId, ideaModelIds));

  const gapIds = gapRows.map((g) => g.id);

  if (gapIds.length === 0) {
    return Response.json({ data: [] });
  }

  // Get all dossiers for these gaps
  const dossierRows = await db
    .select()
    .from(researchDossiers)
    .where(inArray(researchDossiers.gapId, gapIds));

  if (dossierRows.length === 0) {
    return Response.json({ data: [] });
  }

  const dossierIds = dossierRows.map((d) => d.id);

  // 3. For each dossier, fetch sources and conflicts
  const [allSources, allConflicts] = await Promise.all([
    db
      .select()
      .from(researchSources)
      .where(inArray(researchSources.dossierId, dossierIds)),
    db
      .select()
      .from(sourceConflicts)
      .where(inArray(sourceConflicts.dossierId, dossierIds)),
  ]);

  // Group by dossierId
  const sourcesMap = new Map<string, typeof allSources>();
  for (const src of allSources) {
    const arr = sourcesMap.get(src.dossierId);
    if (arr) arr.push(src);
    else sourcesMap.set(src.dossierId, [src]);
  }

  const conflictsMap = new Map<string, typeof allConflicts>();
  for (const conflict of allConflicts) {
    const arr = conflictsMap.get(conflict.dossierId);
    if (arr) arr.push(conflict);
    else conflictsMap.set(conflict.dossierId, [conflict]);
  }

  // 4. Return assembled data
  const data = dossierRows.map((dossier) => ({
    ...dossier,
    sources: sourcesMap.get(dossier.id) ?? [],
    conflicts: conflictsMap.get(dossier.id) ?? [],
  }));

  return Response.json({ data });
}
