import { NextRequest } from 'next/server';
import { and, desc, eq, sql } from 'drizzle-orm';
import { db } from '@/lib/db/connection';
import { auditLog, submissions, sourceDocuments } from '@/lib/db/schema';

// GET /api/autopilot/activity?limit=50&event_type=autopilot_gate_approved
// Recent autopilot audit entries, joined to the submission where possible
// (every autopilot audit row carries metadata.submissionId).
export async function GET(req: NextRequest) {
  const limitParam = Number(req.nextUrl.searchParams.get('limit') ?? 50);
  const limit = Number.isInteger(limitParam) ? Math.min(Math.max(limitParam, 1), 200) : 50;
  const eventType = req.nextUrl.searchParams.get('event_type');

  const conditions = [eq(auditLog.actor, 'autopilot')];
  if (eventType) conditions.push(eq(auditLog.eventType, eventType));

  const rows = await db
    .select({
      id: auditLog.id,
      eventType: auditLog.eventType,
      entityType: auditLog.entityType,
      entityId: auditLog.entityId,
      stage: auditLog.stage,
      newValue: auditLog.newValue,
      metadata: auditLog.metadata,
      createdAt: auditLog.createdAt,
      submissionId: submissions.id,
      submissionUrl: submissions.url,
      sourceTitle: sourceDocuments.title,
    })
    .from(auditLog)
    .leftJoin(
      submissions,
      sql`(${auditLog.metadata}->>'submissionId') = ${submissions.id}::text`,
    )
    .leftJoin(sourceDocuments, eq(sourceDocuments.submissionId, submissions.id))
    .where(and(...conditions))
    .orderBy(desc(auditLog.createdAt))
    .limit(limit * 3); // over-fetch: the sourceDocuments join can fan out

  // Deduplicate audit rows (multiple source_documents per submission)
  const seen = new Set<string>();
  const activity = rows
    .filter((r) => {
      if (seen.has(r.id)) return false;
      seen.add(r.id);
      return true;
    })
    .slice(0, limit);

  return Response.json({ activity });
}
