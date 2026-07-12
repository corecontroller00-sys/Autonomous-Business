import { NextRequest } from 'next/server';
import { asc, eq } from 'drizzle-orm';
import { db } from '@/lib/db/connection';
import { gaps, gapLibraryMatches, libraryProcesses } from '@/lib/db/schema';
import { apiError } from '@/lib/api/errors';

// ---------------------------------------------------------------------------
// GET /api/gaps/[id]/matches — list library match suggestions for a gap
// ---------------------------------------------------------------------------
export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;

  const [gap] = await db
    .select({ id: gaps.id, status: gaps.status })
    .from(gaps)
    .where(eq(gaps.id, id))
    .limit(1);

  if (!gap) return apiError('NOT_FOUND', 'Gap not found', 404);

  const matches = await db
    .select({
      id: gapLibraryMatches.id,
      gapId: gapLibraryMatches.gapId,
      similarity: gapLibraryMatches.similarity,
      rank: gapLibraryMatches.rank,
      fitScore: gapLibraryMatches.fitScore,
      fitVerdict: gapLibraryMatches.fitVerdict,
      fitAssessment: gapLibraryMatches.fitAssessment,
      status: gapLibraryMatches.status,
      decidedBy: gapLibraryMatches.decidedBy,
      decidedAt: gapLibraryMatches.decidedAt,
      createdAt: gapLibraryMatches.createdAt,
      libraryProcessId: libraryProcesses.id,
      libraryProcessName: libraryProcesses.name,
      businessFunction: libraryProcesses.businessFunction,
      libraryProcessStatus: libraryProcesses.status,
      timesSucceeded: libraryProcesses.timesSucceeded,
    })
    .from(gapLibraryMatches)
    .innerJoin(
      libraryProcesses,
      eq(gapLibraryMatches.libraryProcessId, libraryProcesses.id),
    )
    .where(eq(gapLibraryMatches.gapId, id))
    .orderBy(asc(gapLibraryMatches.rank));

  return Response.json({ gapId: id, gapStatus: gap.status, data: matches });
}
