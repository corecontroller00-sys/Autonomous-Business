/**
 * Section 8.1 — Automated integration tests
 *
 * These tests run against the real AutonomousBusiness database.
 * Each test uses a unique URL to avoid conflicts, and afterAll cleans up.
 */

import { describe, it, expect, afterAll } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '../connection';
import {
  submissions,
  ideaModels,
  claimedProcessSteps,
  claimedMetrics,
  toolsMentioned,
  assumptions,
  categoryTags,
  auditLog,
  apiCallsLog,
} from '../schema';
import { logAudit } from '@/lib/audit/log';
import { logApiCall } from '@/lib/audit/api-cost';

// Unique URL per test run to avoid constraint conflicts
const TEST_URL = `https://www.youtube.com/watch?v=integration-${Date.now()}`;

let testSubmissionId: string;
let testIdeaModelId: string;

afterAll(async () => {
  if (!testSubmissionId) return;
  // Delete in dependency order (audit_log and api_calls_log have no cascade from submissions)
  await db.delete(auditLog).where(eq(auditLog.entityId, testSubmissionId));
  await db.delete(apiCallsLog).where(eq(apiCallsLog.submissionId, testSubmissionId));
  // ideaModels cascades → claimedProcessSteps, claimedMetrics, toolsMentioned, assumptions, categoryTags
  await db.delete(ideaModels).where(eq(ideaModels.submissionId, testSubmissionId));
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

  it('persists an idea model with all child records', async () => {
    const [idea] = await db
      .insert(ideaModels)
      .values({
        submissionId: testSubmissionId,
        ideaNumber: 1,
        totalIdeasInSource: 1,
        sourceUrl: TEST_URL,
        sourceCreator: 'Test Channel',
        businessModelType: 'service',
        classificationConfidence: '0.85',
        summary: 'A freelance copywriting service targeting e-commerce brands.',
        timeSensitivity: 'evergreen',
      })
      .returning();

    testIdeaModelId = idea.id;

    await db.insert(claimedProcessSteps).values({
      ideaModelId: idea.id,
      stepNumber: 1,
      description: 'Build a portfolio with three spec pieces',
      category: 'content_creation',
      citationTimestampStart: '01:23',
      citationTimestampEnd: '01:45',
      citationQuote: 'Start by creating three portfolio pieces even if they are unpaid',
      confidence: '0.90',
    });

    await db.insert(claimedMetrics).values({
      ideaModelId: idea.id,
      metricName: 'monthly_revenue',
      value: '$5,000/month',
      citation: 'I was making five grand within 90 days',
    });

    await db.insert(toolsMentioned).values({
      ideaModelId: idea.id,
      toolName: 'Notion',
    });

    await db.insert(assumptions).values({
      ideaModelId: idea.id,
      statement: 'Clients will pay without a portfolio',
      riskLevel: 'high',
      yourContext: 'You may need low-rate starter projects first',
    });

    await db.insert(categoryTags).values({
      ideaModelId: idea.id,
      tag: 'freelancing',
    });

    // Verify all 5 child tables
    const [steps, metrics, tools, assump, tags] = await Promise.all([
      db.select().from(claimedProcessSteps).where(eq(claimedProcessSteps.ideaModelId, idea.id)),
      db.select().from(claimedMetrics).where(eq(claimedMetrics.ideaModelId, idea.id)),
      db.select().from(toolsMentioned).where(eq(toolsMentioned.ideaModelId, idea.id)),
      db.select().from(assumptions).where(eq(assumptions.ideaModelId, idea.id)),
      db.select().from(categoryTags).where(eq(categoryTags.ideaModelId, idea.id)),
    ]);

    expect(steps).toHaveLength(1);
    expect(steps[0].description).toBe('Build a portfolio with three spec pieces');
    expect(steps[0].category).toBe('content_creation');
    expect(steps[0].citationTimestampStart).toBe('01:23');

    expect(metrics).toHaveLength(1);
    expect(metrics[0].metricName).toBe('monthly_revenue');
    expect(metrics[0].value).toBe('$5,000/month');

    expect(tools).toHaveLength(1);
    expect(tools[0].toolName).toBe('Notion');

    expect(assump).toHaveLength(1);
    expect(assump[0].riskLevel).toBe('high');
    expect(assump[0].statement).toBe('Clients will pay without a portfolio');

    expect(tags).toHaveLength(1);
    expect(tags[0].tag).toBe('freelancing');
  });

  it('cascades deletion: removing idea_model removes all child records', async () => {
    // Insert a temporary idea model to test cascade
    const [tempIdea] = await db
      .insert(ideaModels)
      .values({
        submissionId: testSubmissionId,
        ideaNumber: 99,
        totalIdeasInSource: 99,
        sourceUrl: TEST_URL,
        sourceCreator: 'Temp',
        businessModelType: 'other',
        classificationConfidence: '0.10',
        summary: 'Temporary idea for cascade test',
      })
      .returning();

    await db.insert(toolsMentioned).values({ ideaModelId: tempIdea.id, toolName: 'TempTool' });

    // Delete the idea model
    await db.delete(ideaModels).where(eq(ideaModels.id, tempIdea.id));

    // Child record should be gone
    const tools = await db
      .select()
      .from(toolsMentioned)
      .where(eq(toolsMentioned.ideaModelId, tempIdea.id));
    expect(tools).toHaveLength(0);
  });
});

// ─── 8.1b: Multi-idea sequential numbering ────────────────────────────────────

describe('multi-idea submission — sequential idea_number', () => {
  it('multiple idea models get correct idea_number and total_ideas_in_source', async () => {
    // Insert two more idea models for the same submission
    const [idea2] = await db
      .insert(ideaModels)
      .values({
        submissionId: testSubmissionId,
        ideaNumber: 2,
        totalIdeasInSource: 3,
        sourceUrl: TEST_URL,
        sourceCreator: 'Test Channel',
        businessModelType: 'saas',
        classificationConfidence: '0.75',
        summary: 'A SaaS tool for e-commerce merchants.',
      })
      .returning();

    const [idea3] = await db
      .insert(ideaModels)
      .values({
        submissionId: testSubmissionId,
        ideaNumber: 3,
        totalIdeasInSource: 3,
        sourceUrl: TEST_URL,
        sourceCreator: 'Test Channel',
        businessModelType: 'content_creator',
        classificationConfidence: '0.65',
        summary: 'A content creator monetizing via sponsorships.',
      })
      .returning();

    // Update the first idea's total to match
    await db
      .update(ideaModels)
      .set({ totalIdeasInSource: 3 })
      .where(eq(ideaModels.id, testIdeaModelId));

    const allIdeas = await db
      .select()
      .from(ideaModels)
      .where(eq(ideaModels.submissionId, testSubmissionId))
      .orderBy(ideaModels.ideaNumber);

    expect(allIdeas).toHaveLength(3);
    expect(allIdeas[0].ideaNumber).toBe(1);
    expect(allIdeas[1].ideaNumber).toBe(2);
    expect(allIdeas[2].ideaNumber).toBe(3);
    expect(allIdeas.every((i) => i.totalIdeasInSource === 3)).toBe(true);
    expect(allIdeas[1].businessModelType).toBe('saas');
    expect(allIdeas[2].businessModelType).toBe('content_creator');

    // Cleanup extras (keep idea 1 for later tests)
    await db.delete(ideaModels).where(eq(ideaModels.id, idea2.id));
    await db.delete(ideaModels).where(eq(ideaModels.id, idea3.id));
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
      metadata: { ideaCount: 1 },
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
    expect(last.metadata).toMatchObject({ ideaCount: 1 });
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
