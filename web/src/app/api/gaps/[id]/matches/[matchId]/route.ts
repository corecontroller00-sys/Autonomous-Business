import { NextRequest } from 'next/server';
import { and, eq, inArray, ne } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '@/lib/db/connection';
import {
  gaps,
  gapReports,
  processes,
  gapLibraryMatches,
} from '@/lib/db/schema';
import { apiError } from '@/lib/api/errors';
import { logAudit } from '@/lib/audit/log';

const patchBodySchema = z.object({
  action: z.enum(['accept', 'reject']),
  decided_by: z.string().max(200).optional(),
});

// ---------------------------------------------------------------------------
// PATCH /api/gaps/[id]/matches/[matchId] — accept or reject a library match
// ---------------------------------------------------------------------------
export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string; matchId: string }> },
) {
  const { id, matchId } = await params;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return apiError('INVALID_BODY', 'Request body must be valid JSON', 400);
  }

  const parsed = patchBodySchema.safeParse(body);
  if (!parsed.success) {
    return apiError('VALIDATION_ERROR', 'Invalid body', 400, {
      issues: parsed.error.issues,
    });
  }

  const { action } = parsed.data;
  const decidedBy = parsed.data.decided_by ?? 'human';

  const [match] = await db
    .select()
    .from(gapLibraryMatches)
    .where(eq(gapLibraryMatches.id, matchId))
    .limit(1);

  if (!match || match.gapId !== id) {
    return apiError('NOT_FOUND', 'Match not found for this gap', 404);
  }

  if (match.status !== 'suggested') {
    return apiError(
      'INVALID_STATE',
      `Match already decided (status: ${match.status})`,
      409,
    );
  }

  // Load the gap with submission context (needed for research re-trigger).
  const [gapRow] = await db
    .select({
      id: gaps.id,
      stage: gaps.stage,
      description: gaps.description,
      severity: gaps.severity,
      researchability: gaps.researchability,
      status: gaps.status,
      submissionId: processes.submissionId,
    })
    .from(gaps)
    .innerJoin(gapReports, eq(gaps.gapReportId, gapReports.id))
    .innerJoin(processes, eq(gapReports.processId, processes.id))
    .where(eq(gaps.id, id))
    .limit(1);

  if (!gapRow) return apiError('NOT_FOUND', 'Gap not found', 404);

  if (action === 'accept') {
    const now = new Date();

    await db.transaction(async (tx) => {
      await tx
        .update(gapLibraryMatches)
        .set({ status: 'accepted', decidedBy, decidedAt: now })
        .where(eq(gapLibraryMatches.id, matchId));

      // Sibling suggestions lose.
      await tx
        .update(gapLibraryMatches)
        .set({ status: 'rejected', decidedBy, decidedAt: now })
        .where(
          and(
            eq(gapLibraryMatches.gapId, id),
            eq(gapLibraryMatches.status, 'suggested'),
            ne(gapLibraryMatches.id, matchId),
          ),
        );

      await tx
        .update(gaps)
        .set({ status: 'resolved_by_library' })
        .where(eq(gaps.id, id));
    });

    await logAudit({
      eventType: 'library_match_accepted',
      entityType: 'gap',
      entityId: id,
      stage: 'analyze',
      actor: decidedBy,
      oldValue: { matchStatus: 'suggested', gapStatus: gapRow.status },
      newValue: { matchStatus: 'accepted', gapStatus: 'resolved_by_library' },
      metadata: {
        matchId,
        libraryProcessId: match.libraryProcessId,
        submissionId: gapRow.submissionId,
      },
    });

    return Response.json({ ok: true, matchId, status: 'accepted', gapStatus: 'resolved_by_library' });
  }

  // --- reject ---
  await db
    .update(gapLibraryMatches)
    .set({ status: 'rejected', decidedBy, decidedAt: new Date() })
    .where(eq(gapLibraryMatches.id, matchId));

  // If no suggested/accepted matches remain, the gap goes back to research.
  const remaining = await db
    .select({ id: gapLibraryMatches.id })
    .from(gapLibraryMatches)
    .where(
      and(
        eq(gapLibraryMatches.gapId, id),
        inArray(gapLibraryMatches.status, ['suggested', 'accepted']),
      ),
    );

  let researchTriggered = false;
  if (
    remaining.length === 0 &&
    gapRow.status === 'open' &&
    gapRow.researchability !== 'experiment_only'
  ) {
    const { triggerResearchWorkflow } = await import('@/lib/n8n/trigger-research');
    researchTriggered = await triggerResearchWorkflow({
      submissionId: gapRow.submissionId,
      gaps: [
        {
          id: gapRow.id,
          stage: gapRow.stage,
          description: gapRow.description,
          severity: gapRow.severity,
          researchability: gapRow.researchability,
        },
      ],
    });
  }

  await logAudit({
    eventType: 'library_match_rejected',
    entityType: 'gap',
    entityId: id,
    stage: 'analyze',
    actor: decidedBy,
    oldValue: { matchStatus: 'suggested' },
    newValue: { matchStatus: 'rejected' },
    metadata: {
      matchId,
      libraryProcessId: match.libraryProcessId,
      submissionId: gapRow.submissionId,
      remainingMatches: remaining.length,
      researchTriggered,
    },
  });

  return Response.json({ ok: true, matchId, status: 'rejected', researchTriggered });
}
