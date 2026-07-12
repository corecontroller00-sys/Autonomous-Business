import { eq, isNull, ne, or } from 'drizzle-orm';
import { db } from '@/lib/db/connection';
import { libraryProcesses } from '@/lib/db/schema';
import { apiError } from '@/lib/api/errors';
import {
  embed,
  currentEmbeddingModel,
  EmbeddingsUnavailableError,
} from '@/lib/embeddings/client';
import { libraryProcessEmbedText } from '@/lib/embeddings/text';
import type { ContentSnapshot } from '@/lib/library/snapshot';

/**
 * POST /api/library/backfill-embeddings — embed all library processes that
 * have no embedding yet or were embedded with a different (stale) model.
 */
export async function POST() {
  const model = currentEmbeddingModel();

  const stale = await db
    .select()
    .from(libraryProcesses)
    .where(
      or(
        isNull(libraryProcesses.embedding),
        isNull(libraryProcesses.embeddingModel),
        ne(libraryProcesses.embeddingModel, model),
      ),
    );

  if (stale.length === 0) {
    return Response.json({ ok: true, scanned: 0, embedded: 0, model });
  }

  const texts = stale.map((row) => {
    const snapshot = row.contentSnapshot as ContentSnapshot | null;
    return libraryProcessEmbedText({
      name: row.name,
      businessFunction: row.businessFunction,
      category: row.category,
      goal: row.goal,
      expectedOutcome: row.expectedOutcome,
      stepTitles: snapshot?.steps?.map((s) => s.title) ?? [],
    });
  });

  let vectors: number[][];
  try {
    vectors = await embed(texts, 'document');
  } catch (err) {
    if (err instanceof EmbeddingsUnavailableError) {
      return apiError(
        'EMBEDDINGS_UNAVAILABLE',
        `Embeddings provider is not configured: ${err.message}`,
        503,
      );
    }
    const message = err instanceof Error ? err.message : String(err);
    console.error('Embedding backfill failed:', err);
    return apiError('EMBEDDING_FAILED', message, 502);
  }

  let embedded = 0;
  const embeddedAt = new Date();
  for (let i = 0; i < stale.length; i++) {
    await db
      .update(libraryProcesses)
      .set({
        embedding: vectors[i],
        embeddingModel: model,
        embeddedAt,
        updatedAt: new Date(),
      })
      .where(eq(libraryProcesses.id, stale[i].id));
    embedded++;
  }

  return Response.json({ ok: true, scanned: stale.length, embedded, model });
}
