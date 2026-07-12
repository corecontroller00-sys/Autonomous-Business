/**
 * M4 library promotion — integration tests against the real
 * AutonomousBusiness database (same pattern as src/lib/db/__tests__/
 * integration.test.ts). No embedding key is configured in the test env, so
 * these exercise the graceful null-embedding path.
 */

import { describe, it, expect, afterAll, beforeAll } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from '@/lib/db/connection';
import {
  submissions,
  processes,
  processSteps,
  processTools,
  libraryProcesses,
  auditLog,
} from '@/lib/db/schema';
import { promoteProcess, setLibraryStatus } from '../promote';
import type { ContentSnapshot } from '../snapshot';

const TEST_URL = `https://www.youtube.com/watch?v=library-m4-${Date.now()}`;

let testSubmissionId: string;
let testProcessId: string;
let libraryProcessId: string;

beforeAll(async () => {
  const [sub] = await db
    .insert(submissions)
    .values({ url: TEST_URL, source: 'human', status: 'analyzed' })
    .returning();
  testSubmissionId = sub.id;

  const [proc] = await db
    .insert(processes)
    .values({
      submissionId: testSubmissionId,
      processNumber: 1,
      totalProcessesInSource: 1,
      name: 'Library Promotion Test Process',
      category: 'outreach',
      goal: 'Book sales calls via cold email',
      depthScore: '0.85',
      expectedOutcome: '10 calls booked',
      prerequisites: ['email domain warmed up'],
    })
    .returning();
  testProcessId = proc.id;

  await db.insert(processSteps).values([
    {
      processId: testProcessId,
      stepNumber: 1,
      title: 'Build a lead list',
      instruction: 'Scrape 500 leads from Apollo filtered by industry.',
      tips: ['Filter by employee count'],
      confidence: '0.90',
      citationVerified: true,
      citationQuote: 'first you need a list of five hundred leads',
    },
    {
      processId: testProcessId,
      stepNumber: 2,
      title: 'Write the sequence',
      instruction: 'Draft a 3-email sequence with one clear CTA.',
      confidence: '0.70',
      citationVerified: false,
      citationQuote: 'keep the emails short',
    },
  ]);

  await db.insert(processTools).values({
    processId: testProcessId,
    toolName: 'Apollo',
    purpose: 'Lead sourcing',
    isRequired: true,
  });
});

afterAll(async () => {
  if (libraryProcessId) {
    await db.delete(auditLog).where(eq(auditLog.entityId, libraryProcessId));
    await db.delete(libraryProcesses).where(eq(libraryProcesses.id, libraryProcessId));
  }
  if (testProcessId) {
    // cascades: process_steps, process_tools
    await db.delete(processes).where(eq(processes.id, testProcessId));
  }
  if (testSubmissionId) {
    await db.delete(auditLog).where(eq(auditLog.entityId, testSubmissionId));
    await db.delete(submissions).where(eq(submissions.id, testSubmissionId));
  }
});

describe('promoteProcess', () => {
  it('promotes a process with snapshot, taxonomy, quality signals, and null embedding', async () => {
    const row = await promoteProcess({
      processId: testProcessId,
      promotedBy: 'human',
      curatorNotes: 'promising outreach process',
    });

    libraryProcessId = row.id;

    expect(row.sourceProcessId).toBe(testProcessId);
    expect(row.sourceSubmissionId).toBe(testSubmissionId);
    expect(row.name).toBe('Library Promotion Test Process');
    expect(row.status).toBe('candidate');
    expect(row.promotedBy).toBe('human');
    expect(row.curatorNotes).toBe('promising outreach process');
    // outreach → customer_acquisition
    expect(row.businessFunction).toBe('customer_acquisition');
    expect(Number(row.depthScore)).toBeCloseTo(0.85);
    // 1 verified of 2 checked
    expect(Number(row.citationVerificationRate)).toBeCloseTo(0.5);
    // No embedding key in test env → graceful null-embedding path
    expect(row.embedding).toBeNull();
    expect(row.embeddingModel).toBeNull();

    const snapshot = row.contentSnapshot as ContentSnapshot;
    expect(snapshot.steps).toHaveLength(2);
    expect(snapshot.steps[0].step_number).toBe(1);
    expect(snapshot.steps[0].title).toBe('Build a lead list');
    expect(snapshot.steps[0].citation.quote).toBe(
      'first you need a list of five hundred leads',
    );
    expect(snapshot.steps[0].confidence).toBeCloseTo(0.9);
    expect(snapshot.tools).toHaveLength(1);
    expect(snapshot.tools[0].tool_name).toBe('Apollo');
    expect(snapshot.tools[0].is_required).toBe(true);
  });

  it('writes a library_promoted audit log entry', async () => {
    const entries = await db
      .select()
      .from(auditLog)
      .where(eq(auditLog.entityId, libraryProcessId));

    const promoted = entries.find((e) => e.eventType === 'library_promoted');
    expect(promoted).toBeDefined();
    expect(promoted!.entityType).toBe('library_process');
    expect(promoted!.actor).toBe('human');
  });

  it('re-promotion is idempotent and preserves curated state', async () => {
    // Change status first so we can verify re-promotion does not reset it
    await setLibraryStatus(libraryProcessId, 'validated', 'test');

    const row = await promoteProcess({
      processId: testProcessId,
      promotedBy: 'auto',
    });

    // Same row (upsert on source_process_id), no duplicate
    expect(row.id).toBe(libraryProcessId);
    const all = await db
      .select()
      .from(libraryProcesses)
      .where(eq(libraryProcesses.sourceProcessId, testProcessId));
    expect(all).toHaveLength(1);

    // Curated state preserved
    expect(row.status).toBe('validated');
    expect(row.curatorNotes).toBe('promising outreach process');
    expect(row.promotedBy).toBe('human');

    // Content refreshed (updatedAt bumped past promotedAt)
    expect(row.updatedAt.getTime()).toBeGreaterThanOrEqual(row.promotedAt.getTime());
  });

  it('setLibraryStatus updates status with an audit trail', async () => {
    const updated = await setLibraryStatus(libraryProcessId, 'proven', 'tester');
    expect(updated.status).toBe('proven');

    const entries = await db
      .select()
      .from(auditLog)
      .where(eq(auditLog.entityId, libraryProcessId));
    const statusChanges = entries.filter(
      (e) => e.eventType === 'library_status_changed',
    );
    expect(statusChanges.length).toBeGreaterThanOrEqual(2);
    const provenChange = statusChanges.find(
      (e) => (e.newValue as { status?: string })?.status === 'proven',
    );
    expect(provenChange).toBeDefined();
    expect(provenChange!.oldValue).toMatchObject({ status: 'validated' });
    expect(provenChange!.actor).toBe('tester');
  });

  it('throws for an unknown process id', async () => {
    await expect(
      promoteProcess({
        processId: '00000000-0000-0000-0000-000000000000',
        promotedBy: 'human',
      }),
    ).rejects.toThrow(/not found/);
  });
});
