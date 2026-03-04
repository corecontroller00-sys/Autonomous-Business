import { NextRequest } from 'next/server';
import { eq } from 'drizzle-orm';
import { db } from '@/lib/db/connection';
import { ideaModels, businessModelTypes } from '@/lib/db/schema';
import { apiError } from '@/lib/api/errors';
import { logAudit } from '@/lib/audit/log';
import { triggerAnalyzeWorkflow } from '@/lib/n8n/trigger-analyze';

export async function POST(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;

  // 1. Fetch idea model
  const [ideaModel] = await db
    .select()
    .from(ideaModels)
    .where(eq(ideaModels.id, id))
    .limit(1);

  if (!ideaModel) return apiError('NOT_FOUND', 'Idea model not found', 404);

  // 2. Check status — reject if already processing or completed
  if (ideaModel.analyzeStatus === 'processing') {
    return apiError('CONFLICT', 'Analysis is already in progress', 409);
  }
  if (ideaModel.analyzeStatus === 'completed') {
    return apiError('CONFLICT', 'Analysis already completed. Use re-analyze to run again.', 409);
  }

  // 3. Look up framework variant from business_model_types
  const [bmt] = await db
    .select({ frameworkVariant: businessModelTypes.frameworkVariant })
    .from(businessModelTypes)
    .where(eq(businessModelTypes.id, ideaModel.businessModelType))
    .limit(1);

  const frameworkVariant = bmt?.frameworkVariant ?? 'default';

  // 4. Update status to queued
  await db
    .update(ideaModels)
    .set({
      analyzeStatus: 'queued',
      pipelineStage: 'analyze',
      analyzeStatusReason: null,
    })
    .where(eq(ideaModels.id, id));

  // 5. Audit log
  await logAudit({
    eventType: 'analyze_triggered',
    entityType: 'idea_model',
    entityId: id,
    stage: 'analyze',
    actor: 'user',
    oldValue: { analyzeStatus: ideaModel.analyzeStatus },
    newValue: { analyzeStatus: 'queued' },
    metadata: { frameworkVariant },
  });

  // 6. Trigger n8n workflow
  await triggerAnalyzeWorkflow({ ideaModelId: id, frameworkVariant });

  return Response.json({ id, analyzeStatus: 'queued', frameworkVariant });
}
