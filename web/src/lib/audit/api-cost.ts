import { db } from '@/lib/db/connection';
import { apiCallsLog } from '@/lib/db/schema';

export async function logApiCall(params: {
  submissionId?: string;
  ideaModelId?: string;
  stage: 'ingest' | 'analyze' | 'research' | 'synthesize' | 'plan_revision' | 'execute' | 'monitor' | 'diagnose' | 'iterate';
  serviceName: string;
  operation: string;
  modelVersion?: string;
  inputTokens?: number;
  outputTokens?: number;
  apiUnits?: number;
  apiUnitType?: string;
  estimatedCostUsd?: number;
  requestDurationMs?: number;
  success?: boolean;
  errorMessage?: string;
}) {
  await db.insert(apiCallsLog).values({
    submissionId: params.submissionId,
    ideaModelId: params.ideaModelId,
    stage: params.stage,
    serviceName: params.serviceName,
    operation: params.operation,
    modelVersion: params.modelVersion,
    inputTokens: params.inputTokens,
    outputTokens: params.outputTokens,
    apiUnits: params.apiUnits != null ? String(params.apiUnits) : undefined,
    apiUnitType: params.apiUnitType,
    estimatedCostUsd: String(params.estimatedCostUsd ?? 0),
    requestDurationMs: params.requestDurationMs,
    success: params.success ?? true,
    errorMessage: params.errorMessage,
  });
}
