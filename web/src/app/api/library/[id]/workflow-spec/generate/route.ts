import { NextRequest } from 'next/server';
import { eq } from 'drizzle-orm';
import { db } from '@/lib/db/connection';
import { workflowSpecs } from '@/lib/db/schema';
import { apiError } from '@/lib/api/errors';
import { logAudit } from '@/lib/audit/log';
import { triggerClaudePhase } from '@/lib/n8n/webhook-client';
import { compileSpecToPrompt } from '@/lib/workflow-designer/prompt';
import { loadProcessAndSpec, upsertSpec } from '@/lib/workflow-designer/service';
import {
  workflowSpecSchema,
  LAST_COMPILED_PROMPT_KEY,
} from '@/lib/workflow-designer/types';

// ---------------------------------------------------------------------------
// POST /api/library/[id]/workflow-spec/generate — persist the spec (from the
// body if provided, otherwise the saved/default one), compile the prompt,
// stash it on the spec row (_lastCompiledPrompt — copied into the artifact at
// callback time for reproducibility), and trigger the Claude Phase Runner.
// ---------------------------------------------------------------------------
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;

  let body: unknown = null;
  try {
    const text = await req.text();
    if (text.trim()) body = JSON.parse(text);
  } catch {
    return apiError('INVALID_BODY', 'Request body must be valid JSON', 400);
  }

  const loaded = await loadProcessAndSpec(id);
  if (!loaded) return apiError('NOT_FOUND', 'Library process not found', 404);

  // Body may carry an updated spec (either as the root object or under
  // { spec }) — persist it first so the generation matches what's on screen.
  let spec = loaded.spec;
  const bodySpec =
    body && typeof body === 'object' && 'spec' in (body as Record<string, unknown>)
      ? (body as Record<string, unknown>).spec
      : body;
  const bodyCarriesSpec =
    bodySpec !== null &&
    typeof bodySpec === 'object' &&
    Object.keys(bodySpec as Record<string, unknown>).length > 0;
  if (bodyCarriesSpec) {
    const parsed = workflowSpecSchema.safeParse(bodySpec);
    if (!parsed.success) {
      return apiError('VALIDATION_ERROR', 'Invalid workflow spec', 400, {
        issues: parsed.error.issues,
      });
    }
    spec = parsed.data;
  }

  // A spec row must exist before triggering — the callback path needs its id.
  const row = await upsertSpec(id, spec, 'human');

  const prompt = compileSpecToPrompt(spec);

  // Stash the exact compiled prompt on the spec row (reproducibility).
  await db
    .update(workflowSpecs)
    .set({ spec: { ...spec, [LAST_COMPILED_PROMPT_KEY]: prompt } })
    .where(eq(workflowSpecs.id, row.id));

  const triggered = await triggerClaudePhase({
    phase: 'workflow_gen',
    ids: { specId: row.id },
    prompt,
    passthrough: { spec_id: row.id, library_process_id: id },
  });

  if (!triggered) {
    return apiError('TRIGGER_FAILED', 'Could not reach the n8n Claude Phase Runner', 502);
  }

  await logAudit({
    eventType: 'workflow_gen_triggered',
    entityType: 'workflow_spec',
    entityId: row.id,
    actor: 'human',
    newValue: {
      libraryProcessId: id,
      stepCount: spec.steps.length,
      trigger: spec.trigger.type,
      promptChars: prompt.length,
    },
  });

  return Response.json({ ok: true, specId: row.id });
}
