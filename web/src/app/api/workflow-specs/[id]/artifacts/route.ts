import { NextRequest } from 'next/server';
import { desc, eq } from 'drizzle-orm';
import { db } from '@/lib/db/connection';
import { workflowArtifacts, workflowSpecs } from '@/lib/db/schema';
import { apiError } from '@/lib/api/errors';

// ---------------------------------------------------------------------------
// GET /api/workflow-specs/[id]/artifacts — generated workflow versions
// (newest first) with validation summaries + the JSON for view/download.
// ---------------------------------------------------------------------------
export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;

  const [specRow] = await db
    .select({ id: workflowSpecs.id })
    .from(workflowSpecs)
    .where(eq(workflowSpecs.id, id))
    .limit(1);
  if (!specRow) return apiError('NOT_FOUND', 'Workflow spec not found', 404);

  const rows = await db
    .select()
    .from(workflowArtifacts)
    .where(eq(workflowArtifacts.specId, id))
    .orderBy(desc(workflowArtifacts.version));

  return Response.json({
    data: rows.map((r) => {
      const wf = r.workflowJson as Record<string, unknown> | null;
      return {
        id: r.id,
        version: r.version,
        createdAt: r.createdAt,
        validation: r.validation,
        n8nWorkflowId: r.n8nWorkflowId,
        importedAt: r.importedAt,
        nodeCount: wf && Array.isArray(wf.nodes) ? wf.nodes.length : 0,
        workflowJson: r.workflowJson,
      };
    }),
    total: rows.length,
  });
}
