/**
 * Regression tests for respondToGate — the extracted gate-response logic.
 *
 * Written BEFORE the autopilot (M7) starts calling this function so the
 * extraction from the /api/approval-gates/[id]/respond route is provably
 * behavior-preserving. Runs against the real AutonomousBusiness database
 * (same pattern as src/lib/db/__tests__/integration.test.ts).
 *
 * n8n triggers are fire-and-forget; N8N_WEBHOOK_BASE_URL is stubbed to a
 * dead port so no real workflow fires.
 */

import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { eq, inArray } from 'drizzle-orm';
import { db } from '@/lib/db/connection';
import {
  submissions,
  approvalGates,
  ideaIterations,
  auditLog,
} from '@/lib/db/schema';
import { respondToGate } from '../gate-response';

const TEST_URL = `https://www.youtube.com/watch?v=gateresp-${Date.now()}`;

let submissionId: string;
const gateIds: string[] = [];

async function createGate(params: {
  gateType:
    | 'playbook_approval'
    | 'iteration_continuation'
    | 'abandon_confirmation'
    | 'revision_approval';
  payload?: Record<string, unknown>;
  expiresAt?: Date;
  status?: 'pending' | 'approved';
}) {
  const [gate] = await db
    .insert(approvalGates)
    .values({
      submissionId,
      gateType: params.gateType,
      payload: params.payload ?? {},
      expiresAt: params.expiresAt ?? new Date(Date.now() + 72 * 3600 * 1000),
      ...(params.status ? { status: params.status } : {}),
    })
    .returning();
  gateIds.push(gate.id);
  return gate;
}

beforeAll(async () => {
  vi.stubEnv('N8N_WEBHOOK_BASE_URL', 'http://127.0.0.1:59999');
  const [sub] = await db
    .insert(submissions)
    .values({ url: TEST_URL, source: 'human', status: 'diagnosed' })
    .returning();
  submissionId = sub.id;
});

afterAll(async () => {
  vi.unstubAllEnvs();
  await db.delete(auditLog).where(eq(auditLog.entityId, submissionId));
  if (gateIds.length > 0) {
    await db.delete(auditLog).where(inArray(auditLog.entityId, gateIds));
  }
  await db.delete(ideaIterations).where(eq(ideaIterations.submissionId, submissionId));
  await db.delete(approvalGates).where(eq(approvalGates.submissionId, submissionId));
  await db.delete(submissions).where(eq(submissions.id, submissionId));
});

describe('respondToGate — error paths', () => {
  it('returns NOT_FOUND for a nonexistent gate', async () => {
    const result = await respondToGate({
      gateId: '00000000-0000-0000-0000-000000000000',
      action: 'approve',
    });
    expect(result).toEqual({
      ok: false,
      code: 'NOT_FOUND',
      message: 'Approval gate not found',
    });
  });

  it('returns INVALID_ACTION for a bogus action', async () => {
    const result = await respondToGate({
      gateId: '00000000-0000-0000-0000-000000000000',
      // @ts-expect-error deliberately invalid
      action: 'destroy',
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe('INVALID_ACTION');
  });

  it('returns ALREADY_RESPONDED for a non-pending gate', async () => {
    const gate = await createGate({
      gateType: 'iteration_continuation',
      status: 'approved',
    });
    const result = await respondToGate({ gateId: gate.id, action: 'approve' });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe('ALREADY_RESPONDED');
  });

  it('expires a stale gate and returns EXPIRED', async () => {
    const gate = await createGate({
      gateType: 'iteration_continuation',
      expiresAt: new Date(Date.now() - 1000),
    });
    const result = await respondToGate({ gateId: gate.id, action: 'approve' });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe('EXPIRED');

    const [row] = await db
      .select()
      .from(approvalGates)
      .where(eq(approvalGates.id, gate.id));
    expect(row.status).toBe('expired');
  });
});

describe('respondToGate — abandon/success finalization', () => {
  it('success-confirmation payload finalizes as SUCCEEDED', async () => {
    const gate = await createGate({
      gateType: 'abandon_confirmation',
      payload: { what: 'Confirm this business idea test succeeded' },
    });
    const result = await respondToGate({ gateId: gate.id, action: 'approve' });
    expect(result).toMatchObject({ ok: true, status: 'approved', nextAction: 'succeeded' });

    const [sub] = await db
      .select()
      .from(submissions)
      .where(eq(submissions.id, submissionId));
    expect(sub.status).toBe('succeeded');
  });

  it('abandon confirmation finalizes as ABANDONED', async () => {
    // reset status from previous test
    await db
      .update(submissions)
      .set({ status: 'diagnosed' })
      .where(eq(submissions.id, submissionId));

    const gate = await createGate({
      gateType: 'abandon_confirmation',
      payload: { what: 'Confirm abandoning this business idea' },
    });
    const result = await respondToGate({ gateId: gate.id, action: 'approve' });
    expect(result).toMatchObject({ ok: true, status: 'approved', nextAction: 'abandoned' });

    const [sub] = await db
      .select()
      .from(submissions)
      .where(eq(submissions.id, submissionId));
    expect(sub.status).toBe('abandoned');
  });

  it('rejecting an abandon gate leaves direction to the human', async () => {
    await db
      .update(submissions)
      .set({ status: 'diagnosed' })
      .where(eq(submissions.id, submissionId));

    const gate = await createGate({
      gateType: 'abandon_confirmation',
      payload: { what: 'Confirm abandoning this business idea' },
    });
    const result = await respondToGate({ gateId: gate.id, action: 'reject' });
    expect(result).toMatchObject({
      ok: true,
      status: 'rejected',
      nextAction: 'abandonment_rejected_awaiting_direction',
    });
  });
});

describe('respondToGate — iteration continuation', () => {
  it('approving records a transition and reports synthesize_triggered', async () => {
    // Seed an open DIAGNOSED iteration so the state machine has a current state
    await db.insert(ideaIterations).values({
      submissionId,
      iterationNumber: 1,
      state: 'DIAGNOSED',
      trigger: 'monitoring_complete',
    });

    const gate = await createGate({
      gateType: 'iteration_continuation',
      payload: { recommendation: 'tweak' },
    });
    const result = await respondToGate({
      gateId: gate.id,
      action: 'approve',
      respondedBy: 'autopilot',
    });
    expect(result).toMatchObject({
      ok: true,
      status: 'approved',
      nextAction: 'synthesize_triggered',
    });

    // respondedBy stamped on the gate row (autopilot reuse point)
    const [row] = await db
      .select()
      .from(approvalGates)
      .where(eq(approvalGates.id, gate.id));
    expect(row.respondedBy).toBe('autopilot');

    // transition recorded: open iteration is now SYNTHESIZED at iteration 2
    const open = await db
      .select()
      .from(ideaIterations)
      .where(eq(ideaIterations.submissionId, submissionId))
      .orderBy(ideaIterations.enteredAt);
    const latest = open[open.length - 1];
    expect(latest.state).toBe('SYNTHESIZED');
    expect(latest.iterationNumber).toBe(2);
  });

  it('rejecting an iteration gate reports iteration_rejected', async () => {
    const gate = await createGate({
      gateType: 'iteration_continuation',
      payload: { recommendation: 'tweak' },
    });
    const result = await respondToGate({ gateId: gate.id, action: 'reject' });
    expect(result).toMatchObject({
      ok: true,
      status: 'rejected',
      nextAction: 'iteration_rejected',
    });
  });
});
