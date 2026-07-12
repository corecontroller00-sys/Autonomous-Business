/**
 * Section 8.1 — Automated integration tests
 *
 * These tests run against the real AutonomousBusiness database.
 * Each test uses a unique URL to avoid conflicts, and afterAll cleans up.
 *
 * Uses the v2 process-centric tables (processes + children); the v1
 * idea_models cluster is deprecated and no longer exercised here.
 */

import { describe, it, expect, afterAll } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '../connection';
import {
  submissions,
  processes,
  processSteps,
  processTools,
  processMetrics,
  processAssumptions,
  techniques,
  auditLog,
  apiCallsLog,
} from '../schema';
import { logAudit } from '@/lib/audit/log';
import { logApiCall } from '@/lib/audit/api-cost';

// Unique URL per test run to avoid constraint conflicts
const TEST_URL = `https://www.youtube.com/watch?v=integration-${Date.now()}`;

let testSubmissionId: string;
let testProcessId: string;

afterAll(async () => {
  if (!testSubmissionId) return;
  // Delete in dependency order (audit_log and api_calls_log have no cascade from submissions)
  await db.delete(auditLog).where(eq(auditLog.entityId, testSubmissionId));
  await db.delete(apiCallsLog).where(eq(apiCallsLog.submissionId, testSubmissionId));
  // processes cascades → processSteps, processTools, processMetrics, processAssumptions, techniques
  await db.delete(processes).where(eq(processes.submissionId, testSubmissionId));
  await db.delete(submissions).where(eq(submissions.id, testSubmissionId));
});

// ─── 8.1a: Callback persistence ───────────────────────────────────────────────

describe('callback persistence — all child tables', () => {
  it('inserts a submission in processing status', async () => {
    const [sub] = await db
      .insert(submissions)
      .values({ url: TEST_URL, source: 'human', status: 'processing' })
      .returning();

    testSubmissionId = sub.id;
    expect(sub.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(sub.status).toBe('processing');
    expect(sub.retryCount).toBe(0);
  });

  it('persists a process with all child records', async () => {
    const [proc] = await db
      .insert(processes)
      .values({
        submissionId: testSubmissionId,
        processNumber: 1,
        totalProcessesInSource: 1,
        name: 'Build a freelance copywriting portfolio',
        category: 'content_creation',
        goal: 'Land the first three paying e-commerce clients',
        depthScore: '0.85',
        prerequisites: ['Basic copywriting skills'],
        expectedOutcome: 'Three portfolio pieces published',
        sourceUrl: TEST_URL,
        sourceCreator: 'Test Channel',
      })
      .returning();

    testProcessId = proc.id;

    await db.insert(processSteps).values({
      processId: proc.id,
      stepNumber: 1,
      title: 'Create spec pieces',
      instruction: 'Build a portfolio with three spec pieces',
      tips: ['Pick brands you already know'],
      gotchas: ['Do not fake client relationships'],
      citationTimestampStart: '01:23',
      citationTimestampEnd: '01:45',
      citationQuote: 'Start by creating three portfolio pieces even if they are unpaid',
      confidence: '0.90',
    });

    await db.insert(processMetrics).values({
      processId: proc.id,
      metricName: 'monthly_revenue',
      value: '$5,000/month',
      citation: 'I was making five grand within 90 days',
    });

    await db.insert(processTools).values({
      processId: proc.id,
      toolName: 'Notion',
      purpose: 'Client tracking',
      isRequired: false,
    });

    await db.insert(processAssumptions).values({
      processId: proc.id,
      statement: 'Clients will pay without a portfolio',
      riskLevel: 'high',
      yourContext: 'You may need low-rate starter projects first',
    });

    await db.insert(techniques).values({
      processId: proc.id,
      name: 'Spec work outreach',
      description: 'Send unsolicited rewrites to target brands',
      whenToUse: 'When you have zero social proof',
    });

    // Verify all 5 child tables
    const [steps, metrics, tools, assump, techs] = await Promise.all([
      db.select().from(processSteps).where(eq(processSteps.processId, proc.id)),
      db.select().from(processMetrics).where(eq(processMetrics.processId, proc.id)),
      db.select().from(processTools).where(eq(processTools.processId, proc.id)),
      db.select().from(processAssumptions).where(eq(processAssumptions.processId, proc.id)),
      db.select().from(techniques).where(eq(techniques.processId, proc.id)),
    ]);

    expect(steps).toHaveLength(1);
    expect(steps[0].instruction).toBe('Build a portfolio with three spec pieces');
    expect(steps[0].title).toBe('Create spec pieces');
    expect(steps[0].citationTimestampStart).toBe('01:23');
    expect(steps[0].tips).toEqual(['Pick brands you already know']);

    expect(metrics).toHaveLength(1);
    expect(metrics[0].metricName).toBe('monthly_revenue');
    expect(metrics[0].value).toBe('$5,000/month');

    expect(tools).toHaveLength(1);
    expect(tools[0].toolName).toBe('Notion');
    expect(tools[0].isRequired).toBe(false);

    expect(assump).toHaveLength(1);
    expect(assump[0].riskLevel).toBe('high');
    expect(assump[0].statement).toBe('Clients will pay without a portfolio');

    expect(techs).toHaveLength(1);
    expect(techs[0].name).toBe('Spec work outreach');
  });

  it('cascades deletion: removing a process removes all child records', async () => {
    // Insert a temporary process to test cascade
    const [tempProc] = await db
      .insert(processes)
      .values({
        submissionId: testSubmissionId,
        processNumber: 99,
        totalProcessesInSource: 99,
        name: 'Temporary process for cascade test',
        category: 'other',
        goal: 'Verify ON DELETE CASCADE',
        depthScore: '0.10',
      })
      .returning();

    await db.insert(processTools).values({ processId: tempProc.id, toolName: 'TempTool' });

    // Delete the process
    await db.delete(processes).where(eq(processes.id, tempProc.id));

    // Child record should be gone
    const tools = await db
      .select()
      .from(processTools)
      .where(eq(processTools.processId, tempProc.id));
    expect(tools).toHaveLength(0);
  });
});

// ─── 8.1b: Multi-process sequential numbering ─────────────────────────────────

describe('multi-process submission — sequential process_number', () => {
  it('multiple processes get correct process_number and total_processes_in_source', async () => {
    // Insert two more processes for the same submission
    const [proc2] = await db
      .insert(processes)
      .values({
        submissionId: testSubmissionId,
        processNumber: 2,
        totalProcessesInSource: 3,
        name: 'Price and package the service',
        category: 'pricing',
        goal: 'Set a retainer offer merchants accept',
        depthScore: '0.75',
      })
      .returning();

    const [proc3] = await db
      .insert(processes)
      .values({
        submissionId: testSubmissionId,
        processNumber: 3,
        totalProcessesInSource: 3,
        name: 'Grow via sponsorships',
        category: 'audience_building',
        goal: 'Monetize the audience via sponsorships',
        depthScore: '0.65',
      })
      .returning();

    // Update the first process's total to match
    await db
      .update(processes)
      .set({ totalProcessesInSource: 3 })
      .where(eq(processes.id, testProcessId));

    const allProcesses = await db
      .select()
      .from(processes)
      .where(eq(processes.submissionId, testSubmissionId))
      .orderBy(processes.processNumber);

    expect(allProcesses).toHaveLength(3);
    expect(allProcesses[0].processNumber).toBe(1);
    expect(allProcesses[1].processNumber).toBe(2);
    expect(allProcesses[2].processNumber).toBe(3);
    expect(allProcesses.every((p) => p.totalProcessesInSource === 3)).toBe(true);
    expect(allProcesses[1].category).toBe('pricing');
    expect(allProcesses[2].category).toBe('audience_building');

    // Cleanup extras (keep process 1 for later tests)
    await db.delete(processes).where(eq(processes.id, proc2.id));
    await db.delete(processes).where(eq(processes.id, proc3.id));
  });
});

// ─── 8.1c: Audit log transitions ──────────────────────────────────────────────

describe('audit log — status transitions', () => {
  it('logAudit inserts an entry with all fields', async () => {
    await logAudit({
      eventType: 'status_change',
      entityType: 'submission',
      entityId: testSubmissionId,
      stage: 'ingest',
      actor: 'n8n',
      oldValue: { status: 'processing' },
      newValue: { status: 'ingested' },
      metadata: { processCount: 1 },
    });

    const entries = await db
      .select()
      .from(auditLog)
      .where(eq(auditLog.entityId, testSubmissionId))
      .orderBy(auditLog.createdAt);

    expect(entries.length).toBeGreaterThanOrEqual(1);
    const last = entries[entries.length - 1];
    expect(last.eventType).toBe('status_change');
    expect(last.entityType).toBe('submission');
    expect(last.stage).toBe('ingest');
    expect(last.actor).toBe('n8n');
    expect(last.oldValue).toMatchObject({ status: 'processing' });
    expect(last.newValue).toMatchObject({ status: 'ingested' });
    expect(last.metadata).toMatchObject({ processCount: 1 });
  });

  it('logs review decision transition', async () => {
    await logAudit({
      eventType: 'review_decision',
      entityType: 'submission',
      entityId: testSubmissionId,
      stage: 'ingest',
      actor: 'reviewer@example.com',
      oldValue: { status: 'pending_review' },
      newValue: { status: 'approved' },
    });

    const entries = await db
      .select()
      .from(auditLog)
      .where(eq(auditLog.entityId, testSubmissionId))
      .orderBy(auditLog.createdAt);

    const reviewEntry = entries.find((e) => e.eventType === 'review_decision');
    expect(reviewEntry).toBeDefined();
    expect(reviewEntry!.actor).toBe('reviewer@example.com');
    expect(reviewEntry!.newValue).toMatchObject({ status: 'approved' });
  });

  it('logs manual reprocess event', async () => {
    await logAudit({
      eventType: 'manual_reprocess',
      entityType: 'submission',
      entityId: testSubmissionId,
      stage: 'ingest',
      actor: 'user',
      oldValue: { status: 'failed' },
      newValue: { status: 'queued' },
    });

    const entries = await db
      .select()
      .from(auditLog)
      .where(eq(auditLog.entityId, testSubmissionId));

    const reprocessEntry = entries.find((e) => e.eventType === 'manual_reprocess');
    expect(reprocessEntry).toBeDefined();
    expect(reprocessEntry!.oldValue).toMatchObject({ status: 'failed' });
  });
});

// ─── 8.1d: API cost tracking ──────────────────────────────────────────────────

describe('api cost tracking', () => {
  it('logApiCall inserts a yt-dlp entry with zero cost', async () => {
    await logApiCall({
      submissionId: testSubmissionId,
      stage: 'ingest',
      serviceName: 'yt-dlp',
      operation: 'transcript_extraction',
      requestDurationMs: 3200,
      success: true,
    });

    const entries = await db
      .select()
      .from(apiCallsLog)
      .where(eq(apiCallsLog.submissionId, testSubmissionId));

    const ytEntry = entries.find((e) => e.serviceName === 'yt-dlp');
    expect(ytEntry).toBeDefined();
    expect(ytEntry!.operation).toBe('transcript_extraction');
    expect(ytEntry!.requestDurationMs).toBe(3200);
    expect(ytEntry!.success).toBe(true);
    expect(parseFloat(ytEntry!.estimatedCostUsd ?? '0')).toBe(0);
  });

  it('logApiCall inserts a claude_cli entry with duration', async () => {
    await logApiCall({
      submissionId: testSubmissionId,
      stage: 'ingest',
      serviceName: 'claude_cli',
      operation: 'extraction',
      requestDurationMs: 45000,
      success: true,
    });

    const entries = await db
      .select()
      .from(apiCallsLog)
      .where(eq(apiCallsLog.submissionId, testSubmissionId));

    const claudeEntry = entries.find((e) => e.serviceName === 'claude_cli');
    expect(claudeEntry).toBeDefined();
    expect(claudeEntry!.operation).toBe('extraction');
    expect(claudeEntry!.requestDurationMs).toBe(45000);
  });
});

// ─── 8.1e: Status transition — processing → ingested ─────────────────────────

describe('submission status transitions', () => {
  it('updates submission status from processing to ingested', async () => {
    await db
      .update(submissions)
      .set({ status: 'ingested', processingCompletedAt: new Date() })
      .where(eq(submissions.id, testSubmissionId));

    const [updated] = await db
      .select()
      .from(submissions)
      .where(eq(submissions.id, testSubmissionId));

    expect(updated.status).toBe('ingested');
    expect(updated.processingCompletedAt).not.toBeNull();
  });

  it('duplicate URL constraint blocks re-submission of active URL', async () => {
    await expect(
      db.insert(submissions).values({ url: TEST_URL, source: 'human', status: 'queued' }),
    ).rejects.toThrow();
  });

  it('allows re-submission after status is set to rejected', async () => {
    // Rejecting a URL makes it eligible for re-submission (partial unique index)
    await db
      .update(submissions)
      .set({ status: 'rejected' })
      .where(eq(submissions.id, testSubmissionId));

    // Now the same URL should be insertable (rejected is excluded from the unique index)
    const [resubmit] = await db
      .insert(submissions)
      .values({ url: TEST_URL, source: 'human', status: 'queued' })
      .returning();

    expect(resubmit.id).not.toBe(testSubmissionId);

    // Cleanup the re-submission
    await db.delete(submissions).where(eq(submissions.id, resubmit.id));

    // Restore original to 'ingested' for afterAll cleanup ordering
    await db
      .update(submissions)
      .set({ status: 'ingested' })
      .where(eq(submissions.id, testSubmissionId));
  });
});
