import { db } from '@/lib/db/connection';
import { auditLog } from '@/lib/db/schema';

export async function logAudit(params: {
  eventType: string;
  entityType: string;
  entityId: string;
  stage?: 'ingest' | 'analyze' | 'research' | 'synthesize' | 'plan_revision' | 'execute' | 'monitor' | 'diagnose' | 'iterate';
  actor?: string;
  oldValue?: Record<string, unknown>;
  newValue?: Record<string, unknown>;
  metadata?: Record<string, unknown>;
}) {
  await db.insert(auditLog).values({
    eventType: params.eventType,
    entityType: params.entityType,
    entityId: params.entityId,
    stage: params.stage,
    actor: params.actor,
    oldValue: params.oldValue,
    newValue: params.newValue,
    metadata: params.metadata,
  });
}
