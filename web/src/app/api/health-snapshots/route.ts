import { NextRequest } from 'next/server';
import { desc } from 'drizzle-orm';
import { db } from '@/lib/db/connection';
import { pipelineHealthSnapshots } from '@/lib/db/schema';

// ---------------------------------------------------------------------------
// GET /api/health-snapshots — recent daily snapshots, newest first
// ---------------------------------------------------------------------------
export async function GET(req: NextRequest) {
  const limitParam = Number(req.nextUrl.searchParams.get('limit'));
  const limit =
    Number.isInteger(limitParam) && limitParam > 0 ? Math.min(limitParam, 60) : 14;

  const snapshots = await db
    .select()
    .from(pipelineHealthSnapshots)
    .orderBy(desc(pipelineHealthSnapshots.periodEnd))
    .limit(limit);

  return Response.json({ snapshots });
}
