/**
 * Submission → Cowork-style Markdown package.
 *
 * `renderPackageFiles(data)` is pure (fixture-testable); the thin DB loader
 * `loadSubmissionPackageData(submissionId)` maps Drizzle rows into the plain
 * data shapes in ./types. `renderSubmissionPackage(submissionId)` combines
 * both for route handlers.
 *
 * Package layout (mirrors the import format parsed by
 * scripts/cowork-import/parse-package.ts):
 *   00-overview.md
 *   sops/NN-<slug>.md          (one per process)
 *   10-playbook.md             (when a playbook exists)
 *   20-gaps-and-gatekeeping.md
 */
import { asc, desc, eq, inArray } from 'drizzle-orm';
import { db } from '@/lib/db/connection';
import {
  commonMistakes,
  decisionFrameworks,
  executionPlaybooks,
  gapLibraryMatches,
  gapReports,
  gaps,
  libraryProcesses,
  playbookSteps,
  processAssumptions,
  processes,
  processMetrics,
  processSteps,
  processTools,
  researchDossiers,
  sourceDocuments,
  submissions,
  techniques,
} from '@/lib/db/schema';
import type {
  PackageGap,
  PackageProcess,
  RenderedFile,
  SubmissionPackageData,
} from './types';
import { renderOverview } from './overview';
import { renderGapsReport } from './gaps-report';
import { renderPlaybook } from './playbook-md';
import { renderSop, sopFileName } from './sop-template';
import { slugify } from './util';

// ---------------------------------------------------------------------------
// Pure renderer
// ---------------------------------------------------------------------------

export function renderPackageFiles(data: SubmissionPackageData): RenderedFile[] {
  const files: RenderedFile[] = [];

  files.push({ path: '00-overview.md', content: renderOverview(data) });

  for (const process of data.processes) {
    files.push({
      path: sopFileName(process),
      content: renderSop(process, {
        source: data.source,
        siblingProcesses: data.processes,
        withheldGaps: data.gaps.filter(
          (g) => g.gapType === 'withheld' && g.processNumber === process.processNumber,
        ),
      }),
    });
  }

  if (data.playbook) {
    files.push({ path: '10-playbook.md', content: renderPlaybook(data.playbook, data.source) });
  }

  files.push({ path: '20-gaps-and-gatekeeping.md', content: renderGapsReport(data) });

  return files;
}

/** Filename-safe slug for the zip download, derived from the source title. */
export function packageSlug(data: SubmissionPackageData): string {
  return slugify(data.source.title ?? data.source.submissionId);
}

// ---------------------------------------------------------------------------
// DB loader
// ---------------------------------------------------------------------------

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function toStringArray(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null;
  return value.filter((v): v is string => typeof v === 'string');
}

/** Returns null when the submission does not exist. */
export async function loadSubmissionPackageData(
  submissionId: string,
): Promise<SubmissionPackageData | null> {
  if (!UUID_RE.test(submissionId)) return null;

  const [submission] = await db
    .select({ id: submissions.id, url: submissions.url })
    .from(submissions)
    .where(eq(submissions.id, submissionId))
    .limit(1);
  if (!submission) return null;

  const [sourceDoc] = await db
    .select()
    .from(sourceDocuments)
    .where(eq(sourceDocuments.submissionId, submissionId))
    .orderBy(desc(sourceDocuments.createdAt))
    .limit(1);

  const processRows = await db
    .select()
    .from(processes)
    .where(eq(processes.submissionId, submissionId))
    .orderBy(asc(processes.processNumber));

  const processIds = processRows.map((p) => p.id);
  const processNumberById = new Map(processRows.map((p) => [p.id, p.processNumber]));

  let stepRows: (typeof processSteps.$inferSelect)[] = [];
  let techniqueRows: (typeof techniques.$inferSelect)[] = [];
  let dfRows: (typeof decisionFrameworks.$inferSelect)[] = [];
  let mistakeRows: (typeof commonMistakes.$inferSelect)[] = [];
  let toolRows: (typeof processTools.$inferSelect)[] = [];
  let metricRows: (typeof processMetrics.$inferSelect)[] = [];
  let assumptionRows: (typeof processAssumptions.$inferSelect)[] = [];
  if (processIds.length > 0) {
    [stepRows, techniqueRows, dfRows, mistakeRows, toolRows, metricRows, assumptionRows] =
      await Promise.all([
        db.select().from(processSteps).where(inArray(processSteps.processId, processIds)),
        db.select().from(techniques).where(inArray(techniques.processId, processIds)),
        db
          .select()
          .from(decisionFrameworks)
          .where(inArray(decisionFrameworks.processId, processIds)),
        db.select().from(commonMistakes).where(inArray(commonMistakes.processId, processIds)),
        db.select().from(processTools).where(inArray(processTools.processId, processIds)),
        db.select().from(processMetrics).where(inArray(processMetrics.processId, processIds)),
        db
          .select()
          .from(processAssumptions)
          .where(inArray(processAssumptions.processId, processIds)),
      ]);
  }

  const packageProcesses: PackageProcess[] = processRows.map((p) => ({
    id: p.id,
    processNumber: p.processNumber,
    name: p.name,
    category: p.category,
    goal: p.goal,
    depthScore: p.depthScore,
    prerequisites: toStringArray(p.prerequisites),
    expectedOutcome: p.expectedOutcome,
    citationTimestampStart: p.citationTimestampStart,
    citationTimestampEnd: p.citationTimestampEnd,
    steps: stepRows
      .filter((s) => s.processId === p.id)
      .sort((a, b) => a.stepNumber - b.stepNumber)
      .map((s) => ({
        stepNumber: s.stepNumber,
        title: s.title,
        instruction: s.instruction,
        tips: toStringArray(s.tips),
        gotchas: toStringArray(s.gotchas),
        expectedDuration: s.expectedDuration,
        citationTimestampStart: s.citationTimestampStart,
        citationTimestampEnd: s.citationTimestampEnd,
        citationQuote: s.citationQuote,
        confidence: s.confidence,
        citationVerified: s.citationVerified,
        citationMatchScore: s.citationMatchScore,
      })),
    techniques: techniqueRows
      .filter((t) => t.processId === p.id)
      .map((t) => ({
        name: t.name,
        description: t.description,
        implementation: t.implementation,
        whenToUse: t.whenToUse,
        whenNotToUse: t.whenNotToUse,
        citationQuote: t.citationQuote,
      })),
    decisionFrameworks: dfRows
      .filter((d) => d.processId === p.id)
      .map((d) => ({
        name: d.name,
        description: d.description,
        options: Array.isArray(d.options)
          ? (d.options as PackageProcess['decisionFrameworks'][number]['options'])
          : [],
        recommendation: d.recommendation,
        citationQuote: d.citationQuote,
      })),
    commonMistakes: mistakeRows
      .filter((m) => m.processId === p.id)
      .map((m) => ({
        mistake: m.mistake,
        consequence: m.consequence,
        fix: m.fix,
        citationQuote: m.citationQuote,
      })),
    tools: toolRows
      .filter((t) => t.processId === p.id)
      .map((t) => ({
        toolName: t.toolName,
        purpose: t.purpose,
        isRequired: t.isRequired,
        alternatives: toStringArray(t.alternatives),
      })),
    metrics: metricRows
      .filter((m) => m.processId === p.id)
      .map((m) => ({
        metricName: m.metricName,
        value: m.value,
        citation: m.citation,
        verified: m.verified,
      })),
    assumptions: assumptionRows
      .filter((a) => a.processId === p.id)
      .map((a) => ({
        statement: a.statement,
        riskLevel: a.riskLevel,
        yourContext: a.yourContext,
      })),
  }));

  // ── Gaps: latest gap report per process ─────────────────────────────────
  const reportRows =
    processIds.length === 0
      ? []
      : await db
          .select()
          .from(gapReports)
          .where(inArray(gapReports.processId, processIds))
          .orderBy(asc(gapReports.createdAt));

  // Keep only the latest iteration per process (later createdAt wins ties).
  const latestReportByProcess = new Map<string, (typeof reportRows)[number]>();
  for (const report of reportRows) {
    if (!report.processId) continue;
    const current = latestReportByProcess.get(report.processId);
    if (!current || report.iteration >= current.iteration) {
      latestReportByProcess.set(report.processId, report);
    }
  }
  const latestReportIds = [...latestReportByProcess.values()].map((r) => r.id);
  const reportProcessById = new Map(
    [...latestReportByProcess.entries()].map(([processId, report]) => [report.id, processId]),
  );

  const gapRows =
    latestReportIds.length === 0
      ? []
      : await db
          .select()
          .from(gaps)
          .where(inArray(gaps.gapReportId, latestReportIds))
          .orderBy(desc(gaps.severity));

  const gapIds = gapRows.map((g) => g.id);

  const matchRows =
    gapIds.length === 0
      ? []
      : await db
          .select({
            gapId: gapLibraryMatches.gapId,
            status: gapLibraryMatches.status,
            libraryProcessName: libraryProcesses.name,
          })
          .from(gapLibraryMatches)
          .innerJoin(libraryProcesses, eq(gapLibraryMatches.libraryProcessId, libraryProcesses.id))
          .where(inArray(gapLibraryMatches.gapId, gapIds));

  const acceptedMatchesByGap = new Map<string, string[]>();
  for (const m of matchRows) {
    if (m.status !== 'accepted' && m.status !== 'applied') continue;
    const arr = acceptedMatchesByGap.get(m.gapId) ?? [];
    arr.push(m.libraryProcessName);
    acceptedMatchesByGap.set(m.gapId, arr);
  }

  const packageGaps: PackageGap[] = gapRows.map((g) => {
    const processId = reportProcessById.get(g.gapReportId);
    return {
      id: g.id,
      processNumber: processId != null ? (processNumberById.get(processId) ?? null) : null,
      stage: g.stage,
      description: g.description,
      severity: g.severity,
      researchability: g.researchability,
      status: g.status,
      gapType: g.gapType,
      withheldTypes: g.withheldTypes,
      impact: g.impact,
      recommendation: g.recommendation,
      evidenceQuote: g.evidenceQuote,
      evidenceTimestamp: g.evidenceTimestamp,
      libraryMatchNames: acceptedMatchesByGap.get(g.id) ?? [],
    };
  });

  const dossierRows =
    gapIds.length === 0
      ? []
      : await db
          .select({ id: researchDossiers.id })
          .from(researchDossiers)
          .where(inArray(researchDossiers.gapId, gapIds));

  // ── Playbook: latest version for the submission ─────────────────────────
  const [playbookRow] = await db
    .select()
    .from(executionPlaybooks)
    .where(eq(executionPlaybooks.submissionId, submissionId))
    .orderBy(desc(executionPlaybooks.version), desc(executionPlaybooks.createdAt))
    .limit(1);

  let playbook: SubmissionPackageData['playbook'] = null;
  if (playbookRow) {
    const stepRowsPb = await db
      .select({
        stepNumber: playbookSteps.stepNumber,
        action: playbookSteps.action,
        automationTier: playbookSteps.automationTier,
        successCriteria: playbookSteps.successCriteria,
        estimatedCostUsd: playbookSteps.estimatedCostUsd,
        estimatedHours: playbookSteps.estimatedHours,
        sourceType: playbookSteps.sourceType,
        libraryProcessName: libraryProcesses.name,
      })
      .from(playbookSteps)
      .leftJoin(libraryProcesses, eq(playbookSteps.libraryProcessId, libraryProcesses.id))
      .where(eq(playbookSteps.playbookId, playbookRow.id))
      .orderBy(asc(playbookSteps.stepNumber));

    playbook = {
      version: playbookRow.version,
      status: playbookRow.status,
      changeSummary: playbookRow.changeSummary,
      mvt: playbookRow.mvt,
      budgetCapUsd: playbookRow.budgetCapUsd,
      timeBudgetDays: playbookRow.timeBudgetDays,
      abandonCriteria: playbookRow.abandonCriteria,
      steps: stepRowsPb,
    };
  }

  const documentedAt = sourceDoc?.createdAt
    ? new Date(sourceDoc.createdAt).toISOString().slice(0, 10)
    : null;

  return {
    source: {
      submissionId: submission.id,
      url: submission.url,
      title: sourceDoc?.title ?? null,
      channelName: sourceDoc?.channelName ?? null,
      summary: sourceDoc?.summary ?? null,
      businessModelType: sourceDoc?.businessModelType ?? null,
      categoryTags: toStringArray(sourceDoc?.categoryTags),
      documentedAt,
    },
    processes: packageProcesses,
    gaps: packageGaps,
    researchDossierCount: dossierRows.length,
    playbook,
  };
}

// ---------------------------------------------------------------------------
// Combined entry point
// ---------------------------------------------------------------------------

export class PackageRenderError extends Error {
  constructor(
    public code: 'NOT_FOUND' | 'NO_PROCESSES',
    message: string,
  ) {
    super(message);
    this.name = 'PackageRenderError';
  }
}

/**
 * Load + render the full package for a submission.
 * Throws PackageRenderError('NOT_FOUND') for unknown submissions and
 * PackageRenderError('NO_PROCESSES') when nothing has been extracted yet.
 */
export async function renderSubmissionPackage(submissionId: string): Promise<RenderedFile[]> {
  const data = await loadSubmissionPackageData(submissionId);
  if (!data) throw new PackageRenderError('NOT_FOUND', 'Submission not found');
  if (data.processes.length === 0) {
    throw new PackageRenderError('NO_PROCESSES', 'No processes extracted for this submission yet');
  }
  return renderPackageFiles(data);
}
