/**
 * DB side of the Cowork backfill importer. Kept separate from the CLI so
 * `--dry-run` never loads this module (and never opens a DB connection).
 *
 * Assumes DATABASE_URL is already in process.env (the CLI loads .env.local
 * before dynamically importing this file).
 */
import { eq, and, notInArray } from 'drizzle-orm';
import { db } from '@/lib/db/connection';
import {
  submissions,
  sourceDocuments,
  processes,
  processSteps,
  processTools,
  commonMistakes,
  decisionFrameworks,
  processAssumptions,
  gapReports,
  gaps,
} from '@/lib/db/schema';
import { promoteProcess } from '@/lib/library/promote';
import {
  type ParsedPackage,
  type ParsedProcess,
  confidenceToScore,
  impactToSeverity,
  recommendationToResearchability,
  classifyCategory,
  extractVideoId,
  truncate500,
} from './parse-package';

export interface ImportResult {
  slug: string;
  skipped: boolean;
  submissionId?: string;
  processCount: number;
  stepCount: number;
  toolCount: number;
  mistakeCount: number;
  decisionCount: number;
  assumptionRowCount: number;
  gapCounts: { withheld: number; openQuestion: number; assumption: number };
  promotedCount: number;
  warnings: string[];
}

function score(confidence: ParsedProcess['confidence']): string {
  return confidenceToScore(confidence).toFixed(2);
}

/** Processes a parsed package into the DB inside a single transaction. */
export async function importPackage(
  pkg: ParsedPackage,
  opts: { promote: boolean },
): Promise<ImportResult> {
  const annotation = `cowork:${pkg.slug}`;
  const warnings = [...pkg.warnings];

  const result: ImportResult = {
    slug: pkg.slug,
    skipped: false,
    processCount: 0,
    stepCount: 0,
    toolCount: 0,
    mistakeCount: 0,
    decisionCount: 0,
    assumptionRowCount: 0,
    gapCounts: { withheld: 0, openQuestion: 0, assumption: 0 },
    promotedCount: 0,
    warnings,
  };

  // Idempotency: one submission per package slug.
  const [existing] = await db
    .select({ id: submissions.id })
    .from(submissions)
    .where(eq(submissions.annotations, annotation))
    .limit(1);
  if (existing) {
    result.skipped = true;
    result.submissionId = existing.id;
    return result;
  }

  const fallbackUrl = `https://cowork.local/${pkg.slug}`;
  let url = pkg.manifest.url && /^https?:\/\//.test(pkg.manifest.url) ? pkg.manifest.url : fallbackUrl;

  // Partial unique index on submissions.url (active statuses): if another
  // submission already holds this URL (two packages document the same video),
  // fall back to the slug URL so the import still succeeds.
  if (url !== fallbackUrl) {
    const [urlClash] = await db
      .select({ id: submissions.id })
      .from(submissions)
      .where(
        and(
          eq(submissions.url, url),
          notInArray(submissions.status, ['rejected', 'failed', 'unprocessable']),
        ),
      )
      .limit(1);
    if (urlClash) {
      warnings.push(`URL ${url} already used by submission ${urlClash.id} — using fallback URL`);
      url = fallbackUrl;
    }
  }

  const videoId = pkg.manifest.url ? extractVideoId(pkg.manifest.url) : null;
  const totalProcesses = pkg.processes.length;
  const highConfidenceProcessIds: string[] = [];

  await db.transaction(async (tx) => {
    const [submission] = await tx
      .insert(submissions)
      .values({
        url,
        source: 'cowork_backfill',
        submittedBy: 'cowork-importer',
        annotations: annotation,
        status: 'analyzed',
      })
      .returning({ id: submissions.id });
    result.submissionId = submission.id;

    await tx.insert(sourceDocuments).values({
      submissionId: submission.id,
      sourceType: 'youtube_video',
      videoId,
      title: pkg.manifest.title ?? pkg.slug,
      channelName: pkg.manifest.channel ?? null,
      rawContent: pkg.transcript,
      contentFormat: pkg.transcript.includes('-->') ? 'srt' : 'plain',
      metadata: {
        packageSlug: pkg.slug,
        importedAt: new Date().toISOString(),
        duration: pkg.manifest.duration ?? null,
      },
    });

    // Map process number -> { id, category } for gap attachment.
    const byNumber = new Map<number, { id: string; category: string; proc: ParsedProcess }>();

    for (const proc of pkg.processes) {
      const category = classifyCategory(proc.name, proc.purpose);
      const goal = proc.sop?.goal || proc.purpose || proc.name;
      const [row] = await tx
        .insert(processes)
        .values({
          submissionId: submission.id,
          processNumber: proc.number,
          totalProcessesInSource: totalProcesses,
          name: proc.name,
          category,
          goal,
          depthScore: score(proc.confidence),
          prerequisites: proc.sop?.prerequisites ?? [],
          expectedOutcome: proc.sop?.expectedOutcome ?? null,
          sourceUrl: pkg.manifest.url ?? url,
          sourceCreator: pkg.manifest.channel ?? null,
          videoId,
          sourceType: 'youtube_video',
          citationTimestampStart: proc.spanStart ?? null,
          citationTimestampEnd: proc.spanEnd ?? null,
          pipelineStage: 'analyze',
          analyzeStatus: 'completed',
          analyzeCompletedAt: new Date(),
        })
        .returning({ id: processes.id });
      byNumber.set(proc.number, { id: row.id, category, proc });
      result.processCount++;
      if (proc.confidence === 'High') highConfidenceProcessIds.push(row.id);

      const sop = proc.sop;
      if (sop) {
        if (sop.steps.length > 0) {
          await tx.insert(processSteps).values(
            sop.steps.map((s) => ({
              processId: row.id,
              stepNumber: s.stepNumber,
              title: s.title,
              instruction: s.instruction,
              citationTimestampStart: s.timestampStart ?? null,
              citationTimestampEnd: s.timestampEnd ?? null,
              confidence: score(proc.confidence),
            })),
          );
          result.stepCount += sop.steps.length;
        }
        if (sop.tools.length > 0) {
          await tx.insert(processTools).values(
            sop.tools.map((t) => ({
              processId: row.id,
              toolName: t.name,
              purpose: t.note ?? null,
              isRequired: true,
            })),
          );
          result.toolCount += sop.tools.length;
        }
        const mistakes = [...sop.commonMistakes, ...sop.troubleshooting];
        if (mistakes.length > 0) {
          await tx.insert(commonMistakes).values(
            mistakes.map((m) => ({
              processId: row.id,
              mistake: m.mistake,
              consequence: m.consequence ?? null,
              fix: m.fix ?? null,
            })),
          );
          result.mistakeCount += mistakes.length;
        }
        if (sop.decisionPoints.length > 0) {
          await tx.insert(decisionFrameworks).values(
            sop.decisionPoints.map((d) => ({
              processId: row.id,
              name: d.name,
              description: d.description,
              options: [d.description],
            })),
          );
          result.decisionCount += sop.decisionPoints.length;
        }
      }

      const procAssumptions = pkg.assumptions.filter((a) => a.processNumbers.includes(proc.number));
      if (procAssumptions.length > 0) {
        await tx.insert(processAssumptions).values(
          procAssumptions.map((a) => ({
            processId: row.id,
            statement: a.text,
            riskLevel: 'medium' as const,
          })),
        );
        result.assumptionRowCount += procAssumptions.length;
      }
    }

    // Gap reports + gaps. Untagged assumptions/questions/withheld rows attach
    // to the first process (source-level findings need a home).
    const firstNumber = Math.min(...pkg.processes.map((p) => p.number));
    const attachTargets = (nums: number[]): number[] => {
      const valid = nums.filter((n) => byNumber.has(n));
      return valid.length > 0 ? valid : byNumber.size > 0 ? [firstNumber] : [];
    };

    const reportIdByNumber = new Map<number, string>();
    for (const proc of pkg.processes) {
      const entry = byNumber.get(proc.number)!;
      const [report] = await tx
        .insert(gapReports)
        .values({
          processId: entry.id,
          frameworkVariant: entry.category,
          completenessScore: score(proc.confidence),
          iteration: 1,
          analysisNotes: `Imported from Cowork package ${pkg.slug}`,
        })
        .returning({ id: gapReports.id });
      reportIdByNumber.set(proc.number, report.id);
    }

    const reportFor = (n: number) => ({
      reportId: reportIdByNumber.get(n)!,
      category: byNumber.get(n)!.category,
    });

    for (const w of pkg.withheld) {
      for (const n of attachTargets(w.affects)) {
        const entry = reportFor(n);
        const description = truncate500(
          w.whereToLook ? `${w.artifact} — ${w.whereToLook}` : w.artifact,
        );
        await tx.insert(gaps).values({
          gapReportId: entry.reportId,
          stage: entry.category,
          description,
          severity: impactToSeverity(w.impact),
          researchability: recommendationToResearchability(w.recommendation),
          status: w.recommendation === 'safe_to_skip' ? 'resolved' : 'open',
          addedBy: 'importer',
          gapType: 'withheld',
          withheldTypes: w.types.length > 0 ? w.types : null,
          impact: w.impact,
          recommendation: w.recommendation,
          evidenceQuote: w.evidenceQuote ? truncate500(w.evidenceQuote) : null,
          evidenceTimestamp: w.evidenceTimestamp ?? null,
        });
        result.gapCounts.withheld++;
      }
    }

    for (const q of pkg.openQuestions) {
      for (const n of attachTargets(q.processNumbers)) {
        const entry = reportFor(n);
        await tx.insert(gaps).values({
          gapReportId: entry.reportId,
          stage: entry.category,
          description: truncate500(q.text),
          severity: 3,
          researchability: 'medium',
          status: 'open',
          addedBy: 'importer',
          gapType: 'open_question',
        });
        result.gapCounts.openQuestion++;
      }
    }

    for (const a of pkg.assumptions) {
      for (const n of attachTargets(a.processNumbers)) {
        const entry = reportFor(n);
        await tx.insert(gaps).values({
          gapReportId: entry.reportId,
          stage: entry.category,
          description: truncate500(a.text),
          severity: 2,
          researchability: 'low',
          status: 'open',
          addedBy: 'importer',
          gapType: 'assumption',
          evidenceTimestamp: a.timestamp ?? null,
        });
        result.gapCounts.assumption++;
      }
    }
  });

  // Library promotion runs OUTSIDE the transaction (promoteProcess uses the
  // global connection and is idempotent; embedding failures degrade gracefully).
  if (opts.promote) {
    for (const processId of highConfidenceProcessIds) {
      try {
        await promoteProcess({ processId, promotedBy: 'importer' });
        result.promotedCount++;
      } catch (err) {
        warnings.push(`promotion failed for process ${processId}: ${(err as Error).message}`);
      }
    }
  }

  return result;
}

/** Close the shared postgres connection so the CLI can exit cleanly. */
export async function closeDb(): Promise<void> {
  // drizzle-orm/postgres-js exposes the raw client via $client
  const client = (db as unknown as { $client?: { end: () => Promise<void> } }).$client;
  if (client?.end) await client.end();
}
