import { NextRequest } from 'next/server';
import { eq } from 'drizzle-orm';
import { db } from '@/lib/db/connection';
import {
  workflowArtifacts,
  workflowSpecs,
  libraryProcesses,
} from '@/lib/db/schema';
import { apiError } from '@/lib/api/errors';
import { logAudit } from '@/lib/audit/log';
import { deployWorkflow } from '@/lib/n8n/api-client';
import { validateWorkflowJson } from '@/lib/workflow-designer/validate';

// ---------------------------------------------------------------------------
// POST /api/workflow-artifacts/[id]/import — import a generated workflow to
// n8n via the REST API. ALWAYS inactive (deployWorkflow never activates).
// The sanitized JSON (allowed create fields only) is what gets deployed, and
// the artifact + owning library process record the resulting n8n workflow id.
// ---------------------------------------------------------------------------
export async function POST(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;

  const [row] = await db
    .select({
      artifact: workflowArtifacts,
      spec: workflowSpecs,
      process: libraryProcesses,
    })
    .from(workflowArtifacts)
    .innerJoin(workflowSpecs, eq(workflowArtifacts.specId, workflowSpecs.id))
    .innerJoin(
      libraryProcesses,
      eq(workflowSpecs.libraryProcessId, libraryProcesses.id),
    )
    .where(eq(workflowArtifacts.id, id))
    .limit(1);

  if (!row) return apiError('NOT_FOUND', 'Workflow artifact not found', 404);
  const { artifact, process } = row;

  if (artifact.n8nWorkflowId) {
    return apiError(
      'ALREADY_IMPORTED',
      `Artifact already imported as n8n workflow ${artifact.n8nWorkflowId}`,
      409,
    );
  }

  // Re-validate at import time — never ship an invalid or credential-leaking
  // workflow even if a stale validation blob says otherwise.
  const validation = validateWorkflowJson(artifact.workflowJson);
  if (!validation.valid || !validation.sanitized) {
    return apiError('VALIDATION_FAILED', 'Workflow JSON failed validation', 400, {
      issues: validation.issues,
    });
  }

  const name = `[LIB] ${process.name} v${artifact.version}`;

  let workflowId: string;
  try {
    ({ workflowId } = await deployWorkflow(validation.sanitized, name));
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return apiError('IMPORT_FAILED', message.slice(0, 500), 502);
  }

  const importedAt = new Date();
  await db
    .update(workflowArtifacts)
    .set({ n8nWorkflowId: workflowId, importedAt })
    .where(eq(workflowArtifacts.id, id));

  // Copy onto the library process so the library card/detail reflect the
  // reusable workflow.
  await db
    .update(libraryProcesses)
    .set({
      reusableWorkflowJson: validation.sanitized,
      n8nWorkflowId: workflowId,
      updatedAt: importedAt,
    })
    .where(eq(libraryProcesses.id, process.id));

  await logAudit({
    eventType: 'workflow_imported',
    entityType: 'workflow_artifact',
    entityId: id,
    actor: 'human',
    newValue: {
      n8nWorkflowId: workflowId,
      name,
      version: artifact.version,
      libraryProcessId: process.id,
      active: false,
    },
  });

  return Response.json({ ok: true, n8nWorkflowId: workflowId, name });
}
