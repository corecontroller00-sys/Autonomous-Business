// Autopilot — evaluates pending approval gates against the autonomy policy
// and auto-approves the ones the policy allows. Runs on every scheduler tick
// (skipped entirely while the kill switch is on).

import { and, eq, gt } from 'drizzle-orm';
import { db } from '@/lib/db/connection';
import { approvalGates, auditLog } from '@/lib/db/schema';
import { logAudit } from '@/lib/audit/log';
import {
  getEffectivePolicy,
  buildApprovalContext,
  evaluateAutoApproval,
} from '@/lib/orchestrator/autonomy';
import { respondToGate } from '@/lib/orchestrator/gate-response';

export interface AutopilotSummary {
  evaluated: number;
  approved: number;
  refused: Record<string, number>;
}

/** Has this gate already been logged as skipped? (avoid audit spam on every tick) */
async function alreadyLoggedSkip(gateId: string): Promise<boolean> {
  const [row] = await db
    .select({ id: auditLog.id })
    .from(auditLog)
    .where(
      and(
        eq(auditLog.eventType, 'autopilot_skipped'),
        eq(auditLog.entityType, 'approval_gate'),
        eq(auditLog.entityId, gateId),
      ),
    )
    .limit(1);
  return !!row;
}

export async function runAutopilot(): Promise<AutopilotSummary> {
  const summary: AutopilotSummary = { evaluated: 0, approved: 0, refused: {} };

  const pendingGates = await db
    .select()
    .from(approvalGates)
    .where(
      and(eq(approvalGates.status, 'pending'), gt(approvalGates.expiresAt, new Date())),
    )
    .orderBy(approvalGates.createdAt);

  for (const gate of pendingGates) {
    summary.evaluated++;

    try {
      const policy = await getEffectivePolicy(gate.submissionId);
      const ctx = await buildApprovalContext(gate);
      const decision = evaluateAutoApproval(
        { gateType: gate.gateType, payload: gate.payload as Record<string, unknown> | null },
        policy,
        ctx,
      );

      if (decision.approve) {
        const result = await respondToGate({
          gateId: gate.id,
          action: 'approve',
          respondedBy: 'autopilot',
          response: { autoApproved: true, reason: decision.reason },
        });

        if (result.ok) {
          summary.approved++;
          await logAudit({
            eventType: 'autopilot_gate_approved',
            entityType: 'approval_gate',
            entityId: gate.id,
            stage: 'iterate',
            actor: 'autopilot',
            newValue: { status: 'approved', nextAction: result.nextAction },
            metadata: {
              submissionId: gate.submissionId,
              gateType: gate.gateType,
              reason: decision.reason,
            },
          });
        } else {
          summary.refused[result.code] = (summary.refused[result.code] ?? 0) + 1;
        }
      } else {
        summary.refused[decision.reason] = (summary.refused[decision.reason] ?? 0) + 1;

        // Log the skip only once per gate — the first time it is evaluated.
        if (!(await alreadyLoggedSkip(gate.id))) {
          await logAudit({
            eventType: 'autopilot_skipped',
            entityType: 'approval_gate',
            entityId: gate.id,
            stage: 'iterate',
            actor: 'autopilot',
            metadata: {
              submissionId: gate.submissionId,
              gateType: gate.gateType,
              reason: decision.reason,
              autonomyLevel: policy.autonomyLevel,
            },
          });
        }
      }
    } catch (err) {
      summary.refused.error = (summary.refused.error ?? 0) + 1;
      console.error(`autopilot: failed evaluating gate ${gate.id}:`, err);
    }
  }

  return summary;
}
