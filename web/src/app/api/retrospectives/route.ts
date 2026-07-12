import { NextRequest } from 'next/server';
import { desc } from 'drizzle-orm';
import { db } from '@/lib/db/connection';
import { pipelineRetrospectives } from '@/lib/db/schema';

// ---------------------------------------------------------------------------
// GET /api/retrospectives — list weekly retrospectives, newest first
// ---------------------------------------------------------------------------
export async function GET(req: NextRequest) {
  const limitParam = Number(req.nextUrl.searchParams.get('limit'));
  const limit =
    Number.isInteger(limitParam) && limitParam > 0 ? Math.min(limitParam, 50) : 10;

  const retrospectives = await db
    .select()
    .from(pipelineRetrospectives)
    .orderBy(desc(pipelineRetrospectives.createdAt))
    .limit(limit);

  return Response.json({ retrospectives });
}
