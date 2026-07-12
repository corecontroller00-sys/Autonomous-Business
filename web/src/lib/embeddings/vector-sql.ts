/**
 * pgvector SQL helpers (M4 library core).
 */

import { sql, cosineDistance, type SQL } from 'drizzle-orm';
import { libraryProcesses } from '@/lib/db/schema';

/**
 * Cosine similarity (1 - cosine distance) between library process embeddings
 * and the given query vector. Higher = more similar; range [-1, 1].
 */
export function librarySimilarity(vec: number[]): SQL<number> {
  return sql<number>`1 - (${cosineDistance(libraryProcesses.embedding, vec)})`;
}
