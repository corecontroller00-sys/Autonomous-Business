import { db } from '@/lib/db/connection';
import { approvalGates } from '@/lib/db/schema';
import { eq, and, lt } from 'drizzle-orm';
import { logAudit } from '@/lib/audit/log';

/**
 * Find and expire any approval gates past their 72h window.
 * Can be called from a cron/n8n workflow.
 */
export async function expireStaleGates(): Promise<number> {
  const now = new Date();

  // Find pending gates that have expired
  const staleGates = await db
    .select({ id: approvalGates.id, submissionId: approvalGates.submissionId })
    .from(approvalGates)
    .where(
      and(
        eq(approvalGates.status, 'pending'),
        lt(approvalGates.expiresAt, now),
      ),
    );

  for (const gate of staleGates) {
    await db
      .update(approvalGates)
      .set({ status: 'expired' })
      .where(eq(approvalGates.id, gate.id));

    await logAudit({
      eventType: 'gate_expired',
      entityType: 'approval_gate',
      entityId: gate.id,
      stage: 'iterate',
      actor: 'system',
      newValue: { status: 'expired' },
    });
  }

  return staleGates.length;
}
