/**
 * Library promotion (M4 library core).
 *
 * Promotes an ingested process into the reusable library: snapshots its
 * content, derives its business function, computes quality signals, and
 * (best-effort) embeds it for semantic gap matching.
 */

import { eq, sql } from 'drizzle-orm';
import { db } from '@/lib/db/connection';
import {
  processes,
  libraryProcesses,
  type LibraryProcess,
} from '@/lib/db/schema';
import { logAudit } from '@/lib/audit/log';
import { embed, currentEmbeddingModel, EmbeddingsUnavailableError } from '@/lib/embeddings/client';
import { libraryProcessEmbedText } from '@/lib/embeddings/text';
import { functionForCategory } from './taxonomy';
import { buildContentSnapshot } from './snapshot';
import { computeQualitySignals } from './quality';

export type LibraryStatus = 'candidate' | 'validated' | 'proven' | 'archived';
export type PromotedBy = 'human' | 'auto' | 'importer';

export interface PromoteProcessParams {
  processId: string;
  promotedBy: PromotedBy;
  status?: LibraryStatus;
  curatorNotes?: string;
}

/**
 * Idempotent promotion: upserts on the source_process_id unique constraint.
 * Re-promoting an existing entry refreshes its snapshot, quality signals,
 * and embedding — but never overwrites curated state (status, curator notes,
 * promoted_by, usage counters).
 */
export async function promoteProcess(params: PromoteProcessParams): Promise<LibraryProcess> {
  const { processId, promotedBy, status = 'candidate', curatorNotes } = params;

  const [process] = await db
    .select()
    .from(processes)
    .where(eq(processes.id, processId))
    .limit(1);

  if (!process) {
    throw new Error(`Process ${processId} not found — cannot promote to library`);
  }

  const businessFunction = functionForCategory(process.category);
  const [snapshot, quality] = await Promise.all([
    buildContentSnapshot(processId),
    computeQualitySignals(processId),
  ]);

  // Best-effort embedding: degrade gracefully when no provider key is set.
  let embedding: number[] | null = null;
  try {
    const [vec] = await embed(
      [
        libraryProcessEmbedText({
          name: process.name,
          businessFunction,
          category: process.category,
          goal: process.goal,
          expectedOutcome: process.expectedOutcome,
          stepTitles: snapshot.steps.map((s) => s.title),
        }),
      ],
      'document',
    );
    embedding = vec ?? null;
  } catch (err) {
    if (err instanceof EmbeddingsUnavailableError) {
      console.warn(`Library promotion for ${processId}: ${err.message} — storing null embedding`);
    } else {
      throw err;
    }
  }

  const embeddingFields = embedding
    ? {
        embedding,
        embeddingModel: currentEmbeddingModel(),
        embeddedAt: new Date(),
      }
    : {};

  const [row] = await db
    .insert(libraryProcesses)
    .values({
      sourceProcessId: processId,
      sourceSubmissionId: process.submissionId,
      name: process.name,
      summary: process.goal,
      category: process.category,
      businessFunction,
      goal: process.goal,
      expectedOutcome: process.expectedOutcome,
      prerequisites: process.prerequisites,
      contentSnapshot: snapshot,
      status,
      depthScore: process.depthScore,
      citationVerificationRate:
        quality.citationVerificationRate != null
          ? quality.citationVerificationRate.toFixed(2)
          : null,
      embedding: embedding ?? undefined,
      embeddingModel: embedding ? currentEmbeddingModel() : undefined,
      embeddedAt: embedding ? new Date() : undefined,
      promotedBy,
      curatorNotes,
    })
    .onConflictDoUpdate({
      target: libraryProcesses.sourceProcessId,
      // Refresh content/quality; do NOT touch status, curatorNotes,
      // promotedBy/At, or usage counters of an existing row.
      set: {
        name: process.name,
        category: process.category,
        businessFunction,
        goal: process.goal,
        expectedOutcome: process.expectedOutcome,
        prerequisites: process.prerequisites,
        contentSnapshot: snapshot,
        depthScore: process.depthScore,
        citationVerificationRate:
          quality.citationVerificationRate != null
            ? quality.citationVerificationRate.toFixed(2)
            : null,
        ...embeddingFields,
        // DB clock, not JS clock — keeps updatedAt >= promotedAt (defaultNow)
        updatedAt: sql`now()`,
      },
    })
    .returning();

  await logAudit({
    eventType: 'library_promoted',
    entityType: 'library_process',
    entityId: row.id,
    stage: 'analyze',
    actor: promotedBy,
    newValue: {
      sourceProcessId: processId,
      status: row.status,
      businessFunction,
      depthScore: Number(process.depthScore),
    },
    metadata: {
      promotedBy,
      hasEmbedding: embedding != null,
      citationVerificationRate: quality.citationVerificationRate,
      avgStepConfidence: quality.avgStepConfidence,
    },
  });

  return row;
}

/** Update a library process status (audit-logged). */
export async function setLibraryStatus(
  id: string,
  status: LibraryStatus,
  by: string,
): Promise<LibraryProcess> {
  const [existing] = await db
    .select()
    .from(libraryProcesses)
    .where(eq(libraryProcesses.id, id))
    .limit(1);

  if (!existing) {
    throw new Error(`Library process ${id} not found`);
  }

  const [updated] = await db
    .update(libraryProcesses)
    .set({ status, updatedAt: sql`now()` })
    .where(eq(libraryProcesses.id, id))
    .returning();

  await logAudit({
    eventType: 'library_status_changed',
    entityType: 'library_process',
    entityId: id,
    actor: by,
    oldValue: { status: existing.status },
    newValue: { status },
  });

  return updated;
}
