import { NextRequest } from 'next/server';
import { apiError } from '@/lib/api/errors';
import { compileSpecToPrompt } from '@/lib/workflow-designer/prompt';
import { loadProcessAndSpec } from '@/lib/workflow-designer/service';

// ---------------------------------------------------------------------------
// GET /api/library/[id]/workflow-spec/prompt — the generation prompt compiled
// from the CURRENT saved (or default) spec, for the designer's preview pane.
// ---------------------------------------------------------------------------
export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const loaded = await loadProcessAndSpec(id);
  if (!loaded) return apiError('NOT_FOUND', 'Library process not found', 404);

  return Response.json({
    prompt: compileSpecToPrompt(loaded.spec),
    persisted: loaded.specRow !== null,
  });
}
