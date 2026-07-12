import { NextRequest } from 'next/server';
import { eq, and } from 'drizzle-orm';
import { db } from '@/lib/db/connection';
import { approvalGates, sourceDocuments, submissions } from '@/lib/db/schema';

export async function GET(req: NextRequest) {
  const submissionId = req.nextUrl.searchParams.get('submission_id');

  const conditions = [eq(approvalGates.status, 'pending')];
  if (submissionId) {
    conditions.push(eq(approvalGates.submissionId, submissionId));
  }

  const rows = await db
    .select({
      id: approvalGates.id,
      submissionId: approvalGates.submissionId,
      gateType: approvalGates.gateType,
      payload: approvalGates.payload,
      status: approvalGates.status,
      expiresAt: approvalGates.expiresAt,
      createdAt: approvalGates.createdAt,
      submissionUrl: submissions.url,
      sourceTitle: sourceDocuments.title,
      sourceChannel: sourceDocuments.channelName,
    })
    .from(approvalGates)
    .innerJoin(submissions, eq(submissions.id, approvalGates.submissionId))
    .leftJoin(sourceDocuments, eq(sourceDocuments.submissionId, approvalGates.submissionId))
    .where(and(...conditions))
    .orderBy(approvalGates.createdAt);

  // Deduplicate in case multiple source_documents exist per submission
  const seen = new Set<string>();
  const gates = rows.filter((r) => {
    if (seen.has(r.id)) return false;
    seen.add(r.id);
    return true;
  });

  return Response.json({ gates });
}
