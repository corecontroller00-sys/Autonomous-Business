import { asc, count, eq } from 'drizzle-orm';
import { db } from '@/lib/db/connection';
import {
  businessFunctions,
  knowledgeCollectionItems,
  knowledgeCollections,
  libraryProcesses,
} from '@/lib/db/schema';
import { hasWorkflowCondition } from '@/lib/knowledge/filters';

// ---------------------------------------------------------------------------
// GET /api/knowledge/sidebar — all left-rail data in one call:
// business functions with counts, maturity counts, has-workflow count,
// and custom collections with member counts.
// ---------------------------------------------------------------------------
export async function GET() {
  const [functionRows, functionCounts, maturityCounts, workflowCount, collectionRows] =
    await Promise.all([
      db
        .select({ id: businessFunctions.id, label: businessFunctions.label })
        .from(businessFunctions)
        .where(eq(businessFunctions.active, true))
        .orderBy(asc(businessFunctions.label)),
      db
        .select({
          businessFunction: libraryProcesses.businessFunction,
          count: count(),
        })
        .from(libraryProcesses)
        .groupBy(libraryProcesses.businessFunction),
      db
        .select({ status: libraryProcesses.status, count: count() })
        .from(libraryProcesses)
        .groupBy(libraryProcesses.status),
      db
        .select({ count: count() })
        .from(libraryProcesses)
        .where(hasWorkflowCondition()),
      db
        .select({
          id: knowledgeCollections.id,
          name: knowledgeCollections.name,
          count: count(knowledgeCollectionItems.id),
        })
        .from(knowledgeCollections)
        .leftJoin(
          knowledgeCollectionItems,
          eq(knowledgeCollectionItems.collectionId, knowledgeCollections.id),
        )
        .groupBy(knowledgeCollections.id, knowledgeCollections.name)
        .orderBy(asc(knowledgeCollections.name)),
    ]);

  const countByFunction = new Map(
    functionCounts.map((r) => [r.businessFunction, r.count]),
  );
  const maturity: Record<string, number> = {
    candidate: 0,
    validated: 0,
    proven: 0,
    archived: 0,
  };
  for (const r of maturityCounts) maturity[r.status] = r.count;

  return Response.json({
    functions: functionRows.map((f) => ({
      id: f.id,
      label: f.label,
      count: countByFunction.get(f.id) ?? 0,
    })),
    maturity,
    hasWorkflowCount: workflowCount[0]?.count ?? 0,
    collections: collectionRows,
  });
}
