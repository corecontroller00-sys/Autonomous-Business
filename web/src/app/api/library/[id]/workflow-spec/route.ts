import { NextRequest } from 'next/server';
import { apiError } from '@/lib/api/errors';
import { logAudit } from '@/lib/audit/log';
import { workflowSpecSchema } from '@/lib/workflow-designer/types';
import { loadProcessAndSpec, upsertSpec } from '@/lib/workflow-designer/service';

// ---------------------------------------------------------------------------
// GET /api/library/[id]/workflow-spec — the saved spec, or a freshly built
// default derived from the process contentSnapshot (not persisted until the
// first PUT).
// ---------------------------------------------------------------------------
export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const loaded = await loadProcessAndSpec(id);
  if (!loaded) return apiError('NOT_FOUND', 'Library process not found', 404);

  return Response.json({
    specId: loaded.specRow?.id ?? null,
    persisted: loaded.specRow !== null,
    spec: loaded.spec,
    updatedAt: loaded.specRow?.updatedAt ?? null,
    processName: loaded.process.name,
    n8nWorkflowId: loaded.process.n8nWorkflowId,
  });
}

// ---------------------------------------------------------------------------
// PUT /api/library/[id]/workflow-spec — validate + upsert the editable spec.
// Body is the WorkflowSpec object itself.
// ---------------------------------------------------------------------------
export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return apiError('INVALID_BODY', 'Request body must be valid JSON', 400);
  }

  const parsed = workflowSpecSchema.safeParse(body);
  if (!parsed.success) {
    return apiError('VALIDATION_ERROR', 'Invalid workflow spec', 400, {
      issues: parsed.error.issues,
    });
  }

  const loaded = await loadProcessAndSpec(id);
  if (!loaded) return apiError('NOT_FOUND', 'Library process not found', 404);

  const row = await upsertSpec(id, parsed.data, 'human');

  await logAudit({
    eventType: 'workflow_spec_saved',
    entityType: 'workflow_spec',
    entityId: row.id,
    actor: 'human',
    oldValue: loaded.specRow ? { spec: loaded.spec } : undefined,
    newValue: {
      name: parsed.data.name,
      stepCount: parsed.data.steps.length,
      trigger: parsed.data.trigger.type,
      reusable: parsed.data.reusable,
    },
    metadata: { libraryProcessId: id },
  });

  return Response.json({ ok: true, specId: row.id, spec: parsed.data });
}
