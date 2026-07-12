import { NextRequest } from 'next/server';
import { eq, inArray, asc } from 'drizzle-orm';
import { db } from '@/lib/db/connection';
import {
  submissions,
  sourceDocuments,
  processes,
  processSteps,
  techniques,
  decisionFrameworks,
  commonMistakes,
  processTools,
  processMetrics,
  processAssumptions,
  gapReports,
  gaps,
  gapLibraryMatches,
  libraryProcesses,
} from '@/lib/db/schema';
import { apiError } from '@/lib/api/errors';
import { computePostResearchCompleteness } from '@/lib/analysis/completeness';

function groupBy<T>(items: T[], key: (item: T) => string): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const item of items) {
    const k = key(item);
    const arr = map.get(k);
    if (arr) arr.push(item);
    else map.set(k, [item]);
  }
  return map;
}

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;

  // Fetch submission + source doc + processes in parallel (3 queries)
  const [submissionRows, sourceDocRows, procs] = await Promise.all([
    db.select().from(submissions).where(eq(submissions.id, id)).limit(1),
    db.select().from(sourceDocuments).where(eq(sourceDocuments.submissionId, id)).limit(1),
    db.select().from(processes).where(eq(processes.submissionId, id)).orderBy(processes.processNumber),
  ]);

  const submission = submissionRows[0];
  if (!submission) {
    return apiError('NOT_FOUND', 'Submission not found', 404);
  }

  const sourceDoc = sourceDocRows[0];
  const procIds = procs.map((p) => p.id);

  // Fetch all child records in bulk (7 queries, regardless of process count)
  const [allSteps, allTechs, allFrameworks, allMistakes, allTools, allMetrics, allAssumptions] =
    procIds.length > 0
      ? await Promise.all([
          db.select().from(processSteps).where(inArray(processSteps.processId, procIds)).orderBy(asc(processSteps.stepNumber)),
          db.select().from(techniques).where(inArray(techniques.processId, procIds)),
          db.select().from(decisionFrameworks).where(inArray(decisionFrameworks.processId, procIds)),
          db.select().from(commonMistakes).where(inArray(commonMistakes.processId, procIds)),
          db.select().from(processTools).where(inArray(processTools.processId, procIds)),
          db.select().from(processMetrics).where(inArray(processMetrics.processId, procIds)),
          db.select().from(processAssumptions).where(inArray(processAssumptions.processId, procIds)),
        ])
      : [[], [], [], [], [], [], []];

  // Group child records by processId
  const stepsMap = groupBy(allSteps, (s) => s.processId);
  const techsMap = groupBy(allTechs, (t) => t.processId);
  const frameworksMap = groupBy(allFrameworks, (f) => f.processId);
  const mistakesMap = groupBy(allMistakes, (m) => m.processId);
  const toolsMap = groupBy(allTools, (t) => t.processId);
  const metricsMap = groupBy(allMetrics, (m) => m.processId);
  const assumptionsMap = groupBy(allAssumptions, (a) => a.processId);

  // Fetch gap reports + gaps for analyzed processes
  const allGapReports =
    procIds.length > 0
      ? await db
          .select()
          .from(gapReports)
          .where(inArray(gapReports.processId, procIds))
          .orderBy(asc(gapReports.createdAt))
      : [];

  const gapReportIds = allGapReports.map((gr) => gr.id);
  const allGaps =
    gapReportIds.length > 0
      ? await db
          .select()
          .from(gaps)
          .where(inArray(gaps.gapReportId, gapReportIds))
      : [];

  // Library match suggestions per gap (M6)
  const gapIdList = allGaps.map((g) => g.id);
  const allMatches =
    gapIdList.length > 0
      ? await db
          .select({
            id: gapLibraryMatches.id,
            gapId: gapLibraryMatches.gapId,
            similarity: gapLibraryMatches.similarity,
            rank: gapLibraryMatches.rank,
            fitScore: gapLibraryMatches.fitScore,
            fitVerdict: gapLibraryMatches.fitVerdict,
            fitAssessment: gapLibraryMatches.fitAssessment,
            status: gapLibraryMatches.status,
            libraryProcessId: libraryProcesses.id,
            libraryProcessName: libraryProcesses.name,
            libraryProcessStatus: libraryProcesses.status,
            businessFunction: libraryProcesses.businessFunction,
            timesSucceeded: libraryProcesses.timesSucceeded,
          })
          .from(gapLibraryMatches)
          .innerJoin(
            libraryProcesses,
            eq(gapLibraryMatches.libraryProcessId, libraryProcesses.id),
          )
          .where(inArray(gapLibraryMatches.gapId, gapIdList))
          .orderBy(asc(gapLibraryMatches.rank))
      : [];
  const matchesMap = groupBy(allMatches, (m) => m.gapId);

  const gapsMap = groupBy(
    allGaps.map((g) => ({
      ...g,
      // never ship the raw 1024-dim vector to the browser
      embedding: undefined,
      matches: matchesMap.get(g.id) ?? [],
    })),
    (g) => g.gapReportId,
  );
  const gapReportsMap = groupBy(
    allGapReports.map((gr) => ({
      ...gr,
      gaps: gapsMap.get(gr.id) ?? [],
    })),
    (gr) => gr.processId!,
  );

  const processesWithChildren = procs.map((proc) => {
    const procGapReports = gapReportsMap.get(proc.id) ?? [];
    // Latest report (reports are ordered by createdAt asc) — its
    // completeness_score is the untouched original ANALYZE result.
    const latestReport = procGapReports[procGapReports.length - 1];
    const originalCompleteness = latestReport
      ? Number(latestReport.completenessScore)
      : null;
    const postResearchCompleteness =
      latestReport && originalCompleteness !== null
        ? computePostResearchCompleteness(
            originalCompleteness,
            latestReport.gaps.map((g) => ({ severity: g.severity, status: g.status })),
          )
        : null;

    return {
      ...proc,
      steps: stepsMap.get(proc.id) ?? [],
      techniques: techsMap.get(proc.id) ?? [],
      decisionFrameworks: frameworksMap.get(proc.id) ?? [],
      commonMistakes: mistakesMap.get(proc.id) ?? [],
      tools: toolsMap.get(proc.id) ?? [],
      metrics: metricsMap.get(proc.id) ?? [],
      assumptions: assumptionsMap.get(proc.id) ?? [],
      gapReports: procGapReports,
      originalCompleteness,
      postResearchCompleteness,
    };
  });

  // Build source metadata from source_documents row
  const sourceMetadata = sourceDoc
    ? {
        businessModelType: sourceDoc.businessModelType,
        classificationConfidence: sourceDoc.classificationConfidence
          ? Number(sourceDoc.classificationConfidence)
          : null,
        summary: sourceDoc.summary,
        categoryTags: sourceDoc.categoryTags,
        timeSensitivity: sourceDoc.timeSensitivity,
        marketWindowDeadline: sourceDoc.marketWindowDeadline,
      }
    : null;

  return Response.json({
    ...submission,
    sourceTitle: sourceDoc?.title ?? null,
    sourceChannelName: sourceDoc?.channelName ?? null,
    sourceVideoId: sourceDoc?.videoId ?? null,
    sourceMetadata,
    processes: processesWithChildren,
  });
}
