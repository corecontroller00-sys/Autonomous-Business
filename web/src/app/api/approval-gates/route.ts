import { NextRequest } from 'next/server';
import { eq, and } from 'drizzle-orm';
import { db } from '@/lib/db/connection';
import { approvalGates } from '@/lib/db/schema';

export async function GET(req: NextRequest) {
  const submissionId = req.nextUrl.searchParams.get('submission_id');

  const conditions = [eq(approvalGates.status, 'pending')];
  if (submissionId) {
    conditions.push(eq(approvalGates.submissionId, submissionId));
  }

  const gates = await db
    .select({
      id: approvalGates.id,
      submissionId: approvalGates.submissionId,
      gateType: approvalGates.gateType,
      payload: approvalGates.payload,
      status: approvalGates.status,
      expiresAt: approvalGates.expiresAt,
      createdAt: approvalGates.createdAt,
    })
    .from(approvalGates)
    .where(and(...conditions))
    .orderBy(approvalGates.createdAt);

  return Response.json({ gates });
}
