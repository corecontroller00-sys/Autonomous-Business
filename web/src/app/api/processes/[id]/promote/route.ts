import { NextRequest } from 'next/server';
import { z } from 'zod';
import { apiError } from '@/lib/api/errors';
import { promoteProcess } from '@/lib/library/promote';

const bodySchema = z.object({
  curator_notes: z.string().max(2000).optional(),
});

/** Thin alias for POST /api/library — promote this process (human-initiated). */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;

  let curatorNotes: string | undefined;
  try {
    const raw = await req.text();
    if (raw) {
      const parsed = bodySchema.safeParse(JSON.parse(raw));
      if (!parsed.success) {
        return apiError('VALIDATION_ERROR', 'Invalid promote payload', 400, {
          issues: parsed.error.issues,
        });
      }
      curatorNotes = parsed.data.curator_notes;
    }
  } catch {
    return apiError('INVALID_BODY', 'Request body must be valid JSON', 400);
  }

  try {
    const row = await promoteProcess({
      processId: id,
      promotedBy: 'human',
      curatorNotes,
    });
    return Response.json({ ok: true, libraryProcess: row }, { status: 201 });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (message.includes('not found')) {
      return apiError('NOT_FOUND', message, 404);
    }
    console.error('Library promotion failed:', err);
    return apiError('PROMOTION_FAILED', message, 500);
  }
}
