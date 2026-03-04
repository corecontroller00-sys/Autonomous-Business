import { NextRequest } from 'next/server';
import { eq, asc } from 'drizzle-orm';
import { db } from '@/lib/db/connection';
import { auditLog, n8nWorkflowRuns, apiCallsLog } from '@/lib/db/schema';
import { apiError } from '@/lib/api/errors';

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;

  const [auditEntries, workflowRuns, apiCalls] = await Promise.all([
    db
      .select()
      .from(auditLog)
      .where(eq(auditLog.entityId, id))
      .orderBy(asc(auditLog.createdAt)),
    db
      .select()
      .from(n8nWorkflowRuns)
      .where(eq(n8nWorkflowRuns.submissionId, id))
      .orderBy(asc(n8nWorkflowRuns.createdAt)),
    db
      .select()
      .from(apiCallsLog)
      .where(eq(apiCallsLog.submissionId, id))
      .orderBy(asc(apiCallsLog.createdAt)),
  ]);

  return Response.json({
    auditLog: auditEntries,
    workflowRuns,
    apiCalls,
  });
}
