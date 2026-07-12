/**
 * Knowledge Manager API — integration tests against the real
 * AutonomousBusiness database (pattern: src/lib/db/__tests__/integration.test.ts).
 *
 * Creates its own submission/process/library-process fixtures and cleans up
 * in afterAll. The has_workflow smart-filter test relies on the real ASO
 * workflow artifact and is strictly read-only against it.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { NextRequest } from 'next/server';
import { eq, inArray } from 'drizzle-orm';
import { db } from '@/lib/db/connection';
import {
  auditLog,
  knowledgeCollectionItems,
  knowledgeCollections,
  libraryProcesses,
  processes,
  sourceDocuments,
  submissions,
} from '@/lib/db/schema';

import { GET as sidebarGET } from '../sidebar/route';
import { GET as itemsGET } from '../items/route';
import { POST as collectionsPOST } from '../collections/route';
import { PATCH as collectionPATCH, DELETE as collectionDELETE } from '../collections/[id]/route';
import {
  POST as collectionItemsPOST,
  DELETE as collectionItemsDELETE,
} from '../collections/[id]/items/route';

const RUN = Date.now();
const TEST_URL = `https://www.youtube.com/watch?v=knowledge-${RUN}`;
const COLLECTION_NAME = `Knowledge Test Shelf ${RUN}`;
const SECOND_NAME = `Knowledge Second Shelf ${RUN}`;

let submissionId: string;
let processId: string;
let libraryProcessId: string;
const collectionIds: string[] = [];

function req(url: string, init?: RequestInit) {
  return new NextRequest(`http://localhost:3001${url}`, init as never);
}
function jsonReq(url: string, method: string, body: unknown) {
  return req(url, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });

beforeAll(async () => {
  const [sub] = await db
    .insert(submissions)
    .values({ url: TEST_URL, source: 'human', status: 'ingested' })
    .returning();
  submissionId = sub.id;

  await db.insert(sourceDocuments).values({
    submissionId,
    videoId: `knowledge-${RUN}`,
    title: 'Knowledge Manager fixture video',
    channelName: 'Knowledge Test Channel',
    sourceType: 'youtube_video',
    rawContent: 'fixture transcript',
  });

  const [proc] = await db
    .insert(processes)
    .values({
      submissionId,
      processNumber: 1,
      totalProcessesInSource: 1,
      name: `Knowledge fixture process ${RUN}`,
      category: 'tooling',
      goal: 'Exercise the knowledge manager endpoints',
      depthScore: '0.80',
    })
    .returning();
  processId = proc.id;

  const [lib] = await db
    .insert(libraryProcesses)
    .values({
      sourceProcessId: processId,
      sourceSubmissionId: submissionId,
      name: `Knowledge fixture library process ${RUN}`,
      category: 'tooling',
      businessFunction: 'other',
      goal: 'Exercise the knowledge manager endpoints',
      contentSnapshot: {},
      status: 'candidate',
      depthScore: '0.80',
      promotedBy: 'human',
    })
    .returning();
  libraryProcessId = lib.id;
});

afterAll(async () => {
  if (collectionIds.length > 0) {
    await db
      .delete(knowledgeCollections)
      .where(inArray(knowledgeCollections.id, collectionIds));
    await db.delete(auditLog).where(inArray(auditLog.entityId, collectionIds));
  }
  if (libraryProcessId) {
    await db.delete(libraryProcesses).where(eq(libraryProcesses.id, libraryProcessId));
  }
  if (submissionId) {
    await db.delete(processes).where(eq(processes.submissionId, submissionId));
    await db.delete(sourceDocuments).where(eq(sourceDocuments.submissionId, submissionId));
    await db.delete(submissions).where(eq(submissions.id, submissionId));
  }
});

// ─── Collections CRUD ─────────────────────────────────────────────────────────

describe('knowledge collections CRUD', () => {
  it('creates a collection', async () => {
    const res = await collectionsPOST(
      jsonReq('/api/knowledge/collections', 'POST', { name: COLLECTION_NAME }),
    );
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.collection.name).toBe(COLLECTION_NAME);
    collectionIds.push(body.collection.id);

    const audits = await db
      .select()
      .from(auditLog)
      .where(eq(auditLog.entityId, body.collection.id));
    expect(audits.some((a) => a.eventType === 'knowledge_collection_created')).toBe(true);
  });

  it('rejects a duplicate name case-insensitively with 409', async () => {
    const res = await collectionsPOST(
      jsonReq('/api/knowledge/collections', 'POST', { name: COLLECTION_NAME.toUpperCase() }),
    );
    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.error.code).toBe('NAME_CONFLICT');
  });

  it('renames a collection and rejects rename onto an existing name', async () => {
    const res2 = await collectionsPOST(
      jsonReq('/api/knowledge/collections', 'POST', { name: SECOND_NAME }),
    );
    expect(res2.status).toBe(201);
    const second = (await res2.json()).collection;
    collectionIds.push(second.id);

    const renamed = await collectionPATCH(
      jsonReq(`/api/knowledge/collections/${second.id}`, 'PATCH', {
        name: `${SECOND_NAME} renamed`,
      }),
      ctx(second.id),
    );
    expect(renamed.status).toBe(200);
    expect((await renamed.json()).collection.name).toBe(`${SECOND_NAME} renamed`);

    const conflict = await collectionPATCH(
      jsonReq(`/api/knowledge/collections/${second.id}`, 'PATCH', { name: COLLECTION_NAME }),
      ctx(second.id),
    );
    expect(conflict.status).toBe(409);
  });

  it('returns 404 for a missing collection', async () => {
    const missing = '00000000-0000-4000-8000-000000000000';
    const res = await collectionPATCH(
      jsonReq(`/api/knowledge/collections/${missing}`, 'PATCH', { name: 'x' }),
      ctx(missing),
    );
    expect(res.status).toBe(404);
  });
});

// ─── Items add/remove ─────────────────────────────────────────────────────────

describe('knowledge collection items', () => {
  it('bulk-adds a library process (idempotent)', async () => {
    const id = collectionIds[0];
    const res = await collectionItemsPOST(
      jsonReq(`/api/knowledge/collections/${id}/items`, 'POST', {
        library_process_ids: [libraryProcessId],
      }),
      ctx(id),
    );
    expect(res.status).toBe(200);
    expect((await res.json()).added).toBe(1);

    // Re-add is a no-op
    const again = await collectionItemsPOST(
      jsonReq(`/api/knowledge/collections/${id}/items`, 'POST', {
        library_process_ids: [libraryProcessId],
      }),
      ctx(id),
    );
    expect((await again.json()).added).toBe(0);

    const rows = await db
      .select()
      .from(knowledgeCollectionItems)
      .where(eq(knowledgeCollectionItems.collectionId, id));
    expect(rows).toHaveLength(1);
  });

  it('items endpoint returns collection members', async () => {
    const id = collectionIds[0];
    const res = await itemsGET(req(`/api/knowledge/items?collection=${id}`));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.processes.map((p: { id: string }) => p.id)).toContain(libraryProcessId);
  });

  it('bulk-removes items', async () => {
    const id = collectionIds[0];
    const res = await collectionItemsDELETE(
      jsonReq(`/api/knowledge/collections/${id}/items`, 'DELETE', {
        library_process_ids: [libraryProcessId],
      }),
      ctx(id),
    );
    expect(res.status).toBe(200);
    expect((await res.json()).removed).toBe(1);

    const after = await itemsGET(req(`/api/knowledge/items?collection=${id}`));
    expect((await after.json()).processes).toHaveLength(0);
  });
});

// ─── Sidebar ──────────────────────────────────────────────────────────────────

describe('knowledge sidebar', () => {
  it('returns function/maturity/workflow counts and collections including seeded rows', async () => {
    const res = await sidebarGET();
    expect(res.status).toBe(200);
    const body = await res.json();

    expect(body.functions).toHaveLength(8);
    const other = body.functions.find((f: { id: string }) => f.id === 'other');
    expect(other.count).toBeGreaterThanOrEqual(1); // includes our fixture

    expect(body.maturity.candidate).toBeGreaterThanOrEqual(1);
    expect(body.hasWorkflowCount).toBeGreaterThanOrEqual(1); // the ASO artifact

    const names = body.collections.map((c: { name: string }) => c.name);
    expect(names).toContain(COLLECTION_NAME);
  });
});

// ─── Items endpoint sections ──────────────────────────────────────────────────

describe('knowledge items sections', () => {
  it('returns the three typed sections for a maturity selection', async () => {
    const res = await itemsGET(req('/api/knowledge/items?maturity=candidate'));
    expect(res.status).toBe(200);
    const body = await res.json();

    expect(Array.isArray(body.processes)).toBe(true);
    expect(Array.isArray(body.workflows)).toBe(true);
    expect(Array.isArray(body.sources)).toBe(true);

    const fixture = body.processes.find((p: { id: string }) => p.id === libraryProcessId);
    expect(fixture).toBeDefined();
    expect(fixture.status).toBe('candidate');
    expect(fixture.functionLabel).toBe('Other');

    const source = body.sources.find(
      (s: { submissionId: string }) => s.submissionId === submissionId,
    );
    expect(source).toBeDefined();
    expect(source.title).toBe('Knowledge Manager fixture video');
    expect(source.channelName).toBe('Knowledge Test Channel');
    expect(source.processCount).toBeGreaterThanOrEqual(1);
    expect(source.processIds).toContain(libraryProcessId);
  });

  it('has_workflow smart filter returns the ASO process with its artifact', async () => {
    const res = await itemsGET(req('/api/knowledge/items?smart=has_workflow'));
    expect(res.status).toBe(200);
    const body = await res.json();

    expect(body.processes.length).toBeGreaterThanOrEqual(1);
    expect(body.workflows.length).toBeGreaterThanOrEqual(1);

    const aso = body.workflows.find((w: { name: string }) => w.name.includes('ASO'));
    expect(aso).toBeDefined();
    expect(aso.latestVersion).toBeGreaterThanOrEqual(1);
    expect(aso.artifactId).toMatch(/^[0-9a-f-]{36}$/);
    // Every workflow row belongs to a process in the selection
    const processIds = new Set(body.processes.map((p: { id: string }) => p.id));
    expect(processIds.has(aso.libraryProcessId)).toBe(true);
  });

  it('rejects multiple selection params and bad values', async () => {
    const multi = await itemsGET(req('/api/knowledge/items?maturity=candidate&smart=has_workflow'));
    expect(multi.status).toBe(400);

    const badMaturity = await itemsGET(req('/api/knowledge/items?maturity=bogus'));
    expect(badMaturity.status).toBe(400);

    const badSmart = await itemsGET(req('/api/knowledge/items?smart=bogus'));
    expect(badSmart.status).toBe(400);
  });

  it('search selection matches name/goal/summary', async () => {
    const res = await itemsGET(req(`/api/knowledge/items?q=Knowledge fixture library`));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.processes.map((p: { id: string }) => p.id)).toContain(libraryProcessId);
  });
});

// ─── Delete collection ────────────────────────────────────────────────────────

describe('knowledge collection deletion', () => {
  it('deletes a collection and cascades its items', async () => {
    const id = collectionIds[0];
    // Put an item back in so the cascade path is exercised
    await collectionItemsPOST(
      jsonReq(`/api/knowledge/collections/${id}/items`, 'POST', {
        library_process_ids: [libraryProcessId],
      }),
      ctx(id),
    );

    const res = await collectionDELETE(req(`/api/knowledge/collections/${id}`), ctx(id));
    expect(res.status).toBe(200);

    const remaining = await db
      .select()
      .from(knowledgeCollectionItems)
      .where(eq(knowledgeCollectionItems.collectionId, id));
    expect(remaining).toHaveLength(0);

    const rows = await db
      .select()
      .from(knowledgeCollections)
      .where(eq(knowledgeCollections.id, id));
    expect(rows).toHaveLength(0);
  });
});
