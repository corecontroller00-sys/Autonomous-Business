/**
 * Gap → library semantic matching (M6 gap filling).
 *
 * After ANALYZE persists gaps, this module embeds each open gap and searches
 * the reusable process library for candidate processes that could fill it.
 * Kept matches are persisted to gap_library_matches as 'suggested' for human
 * (or auto) accept/reject.
 *
 * All embedding paths degrade gracefully: when no embedding provider key is
 * configured, matchGapsToLibrary logs a warning and returns [] so the
 * ANALYZE → RESEARCH flow behaves exactly as it does today.
 */

import { and, desc, eq, inArray, isNotNull, ne } from 'drizzle-orm';
import { sql } from 'drizzle-orm';
import { db } from '@/lib/db/connection';
import {
  gaps,
  gapReports,
  processes,
  libraryProcesses,
  gapLibraryMatches,
} from '@/lib/db/schema';
import { logAudit } from '@/lib/audit/log';
import { embed, EmbeddingsUnavailableError } from '@/lib/embeddings/client';
import { gapEmbedText } from '@/lib/embeddings/text';
import { librarySimilarity } from '@/lib/embeddings/vector-sql';
import { mapGapStageToFunctions } from './taxonomy';
import { SUGGEST_THRESHOLD } from './config';

/** Max library candidates considered per gap. */
const CANDIDATE_LIMIT = 5;

export interface GapMatchResult {
  gapId: string;
  /** Number of library matches kept (≥ threshold) for this gap. */
  matchCount: number;
  /** IDs of NEWLY inserted gap_library_matches rows (excludes conflicts). */
  matchIds: string[];
}

export interface GapCandidateContext {
  id: string;
  stage: string;
  submissionId: string;
}

/**
 * Steps 4–5 of the matching flow for a single gap, callable with a synthetic
 * vector (so it is testable without an embedding provider):
 * query the library for candidates, keep those above SUGGEST_THRESHOLD,
 * insert 'suggested' matches (dedupe on (gapId, libraryProcessId)), and
 * increment times_suggested for newly inserted matches only.
 */
export async function findCandidatesForGap(
  gap: GapCandidateContext,
  vec: number[],
): Promise<{ matchCount: number; matchIds: string[] }> {
  const functions = mapGapStageToFunctions(gap.stage);

  const conditions = [
    inArray(libraryProcesses.status, ['candidate', 'validated', 'proven']),
    isNotNull(libraryProcesses.embedding),
    ne(libraryProcesses.sourceSubmissionId, gap.submissionId),
  ];
  if (functions.length > 0) {
    conditions.push(inArray(libraryProcesses.businessFunction, functions));
  }

  const similarity = librarySimilarity(vec);
  const candidates = await db
    .select({ libraryProcessId: libraryProcesses.id, similarity })
    .from(libraryProcesses)
    .where(and(...conditions))
    .orderBy(desc(similarity))
    .limit(CANDIDATE_LIMIT);

  const kept = candidates.filter((c) => Number(c.similarity) >= SUGGEST_THRESHOLD);
  if (kept.length === 0) return { matchCount: 0, matchIds: [] };

  const inserted = await db
    .insert(gapLibraryMatches)
    .values(
      kept.map((c, i) => ({
        gapId: gap.id,
        libraryProcessId: c.libraryProcessId,
        similarity: Number(c.similarity).toFixed(3),
        rank: i + 1,
        status: 'suggested' as const,
      })),
    )
    .onConflictDoNothing({
      target: [gapLibraryMatches.gapId, gapLibraryMatches.libraryProcessId],
    })
    .returning({
      id: gapLibraryMatches.id,
      libraryProcessId: gapLibraryMatches.libraryProcessId,
    });

  if (inserted.length > 0) {
    await db
      .update(libraryProcesses)
      .set({ timesSuggested: sql`${libraryProcesses.timesSuggested} + 1` })
      .where(
        inArray(
          libraryProcesses.id,
          inserted.map((m) => m.libraryProcessId),
        ),
      );
  }

  return { matchCount: kept.length, matchIds: inserted.map((m) => m.id) };
}

/**
 * Match a set of freshly-persisted gaps against the library.
 *
 * Fail-open: when embeddings are unavailable (no provider key) this logs a
 * warning and returns [] — callers must treat that as "no gaps matched".
 */
export async function matchGapsToLibrary(gapIds: string[]): Promise<GapMatchResult[]> {
  if (gapIds.length === 0) return [];

  // 1. Load gaps + business context (process name/goal/category, submission).
  const rows = await db
    .select({
      id: gaps.id,
      stage: gaps.stage,
      description: gaps.description,
      status: gaps.status,
      recommendation: gaps.recommendation,
      processName: processes.name,
      processGoal: processes.goal,
      processCategory: processes.category,
      submissionId: processes.submissionId,
    })
    .from(gaps)
    .innerJoin(gapReports, eq(gaps.gapReportId, gapReports.id))
    .innerJoin(processes, eq(gapReports.processId, processes.id))
    .where(inArray(gaps.id, gapIds));

  // 2. Skip gaps that should not be library-filled.
  const eligible = rows.filter(
    (g) => g.status === 'open' && g.recommendation !== 'safe_to_skip',
  );
  if (eligible.length === 0) return [];

  // 3. Embed all gap texts in one batch. Fail open when unavailable.
  let vectors: number[][];
  try {
    vectors = await embed(
      eligible.map((g) =>
        gapEmbedText({
          description: g.description,
          stage: g.stage,
          processName: g.processName,
          processGoal: g.processGoal,
          processCategory: g.processCategory,
        }),
      ),
      'query',
    );
  } catch (err) {
    if (err instanceof EmbeddingsUnavailableError) {
      console.warn(`Library gap matching skipped: ${err.message}`);
      return [];
    }
    throw err;
  }

  // Persist gap embeddings (best-effort, per gap).
  for (let i = 0; i < eligible.length; i++) {
    const vec = vectors[i];
    if (!vec) continue;
    await db.update(gaps).set({ embedding: vec }).where(eq(gaps.id, eligible[i].id));
  }

  // 4–5. Per-gap candidate search + match persistence.
  const results: GapMatchResult[] = [];
  for (let i = 0; i < eligible.length; i++) {
    const gap = eligible[i];
    const vec = vectors[i];
    if (!vec) {
      results.push({ gapId: gap.id, matchCount: 0, matchIds: [] });
      continue;
    }
    const { matchCount, matchIds } = await findCandidatesForGap(
      { id: gap.id, stage: gap.stage, submissionId: gap.submissionId },
      vec,
    );
    results.push({ gapId: gap.id, matchCount, matchIds });
  }

  // 6. Audit per submission.
  const bySubmission = new Map<string, GapMatchResult[]>();
  for (let i = 0; i < eligible.length; i++) {
    const list = bySubmission.get(eligible[i].submissionId) ?? [];
    list.push(results[i]);
    bySubmission.set(eligible[i].submissionId, list);
  }
  for (const [submissionId, subResults] of bySubmission) {
    try {
      await logAudit({
        eventType: 'library_matches_suggested',
        entityType: 'submission',
        entityId: submissionId,
        stage: 'analyze',
        actor: 'system',
        metadata: {
          gapsConsidered: subResults.length,
          gapsMatched: subResults.filter((r) => r.matchCount > 0).length,
          totalMatches: subResults.reduce((sum, r) => sum + r.matchCount, 0),
          newMatches: subResults.reduce((sum, r) => sum + r.matchIds.length, 0),
        },
      });
    } catch (err) {
      console.error('Failed to audit library match suggestions:', err);
    }
  }

  return results;
}
