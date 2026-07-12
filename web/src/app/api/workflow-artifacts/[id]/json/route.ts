import { NextRequest } from 'next/server';
import { eq } from 'drizzle-orm';
import { db } from '@/lib/db/connection';
import { libraryProcesses, workflowArtifacts, workflowSpecs } from '@/lib/db/schema';
import { apiError } from '@/lib/api/errors';

// ---------------------------------------------------------------------------
// GET /api/workflow-artifacts/[id]/json — download the generated n8n
// workflow JSON for one artifact (used by the Knowledge Manager tables).
// ---------------------------------------------------------------------------
export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;

  const [row] = await db
    .select({
      workflowJson: workflowArtifacts.workflowJson,
      version: workflowArtifacts.version,
      processName: libraryProcesses.name,
    })
    .from(workflowArtifacts)
    .innerJoin(workflowSpecs, eq(workflowArtifacts.specId, workflowSpecs.id))
    .innerJoin(libraryProcesses, eq(workflowSpecs.libraryProcessId, libraryProcesses.id))
    .where(eq(workflowArtifacts.id, id))
    .limit(1);

  if (!row) return apiError('NOT_FOUND', 'Workflow artifact not found', 404);

  const slug = (row.processName ?? 'workflow')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);

  return new Response(JSON.stringify(row.workflowJson, null, 2), {
    headers: {
      'Content-Type': 'application/json',
      'Content-Disposition': `attachment; filename="${slug}-v${row.version}.json"`,
    },
  });
}
