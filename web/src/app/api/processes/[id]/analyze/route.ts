import { NextRequest } from 'next/server';
import { eq } from 'drizzle-orm';
import { db } from '@/lib/db/connection';
import { processes } from '@/lib/db/schema';
import { apiError } from '@/lib/api/errors';
import { logAudit } from '@/lib/audit/log';
import { triggerProcessAnalyzeWorkflow } from '@/lib/n8n/trigger-analyze';

export async function POST(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;

  // 1. Fetch process
  const [process] = await db
    .select()
    .from(processes)
    .where(eq(processes.id, id))
    .limit(1);

  if (!process) return apiError('NOT_FOUND', 'Process not found', 404);

  // 2. Check status — reject if already processing
  if (process.analyzeStatus === 'processing') {
    return apiError('CONFLICT', 'Analysis is already in progress for this process', 409);
  }

  // 3. Update status to queued
  await db
    .update(processes)
    .set({
      analyzeStatus: 'queued',
      pipelineStage: 'analyze',
      analyzeStatusReason: null,
      analyzeStartedAt: new Date(),
    })
    .where(eq(processes.id, id));

  // 4. Audit log
  await logAudit({
    eventType: 'analyze_triggered',
    entityType: 'process',
    entityId: id,
    stage: 'analyze',
    actor: 'user',
    oldValue: { analyzeStatus: process.analyzeStatus },
    newValue: { analyzeStatus: 'queued' },
    metadata: { submissionId: process.submissionId, category: process.category },
  });

  // 5. Trigger n8n workflow
  await triggerProcessAnalyzeWorkflow({
    processId: id,
    submissionId: process.submissionId,
    category: process.category,
  });

  return Response.json({ id, analyzeStatus: 'queued' });
}
