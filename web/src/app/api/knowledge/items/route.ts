import { NextRequest } from 'next/server';
import { desc, eq, ilike, inArray, or, sql, type SQL } from 'drizzle-orm';
import { db } from '@/lib/db/connection';
import {
  businessFunctions,
  knowledgeCollectionItems,
  libraryProcesses,
  sourceDocuments,
  workflowArtifacts,
  workflowSpecs,
} from '@/lib/db/schema';
import { apiError } from '@/lib/api/errors';
import { hasWorkflowCondition } from '@/lib/knowledge/filters';

const LIBRARY_STATUSES = ['candidate', 'validated', 'proven', 'archived'] as const;

// ---------------------------------------------------------------------------
// GET /api/knowledge/items — the three typed sections (processes, workflows,
// sources) for the current left-rail selection. Exactly one selection param:
//   ?function=<business_function id>
//   ?maturity=candidate|validated|proven|archived
//   ?smart=has_workflow
//   ?collection=<collection uuid>
//   ?q=<search across name/goal/summary>
// No param = all library processes.
// ---------------------------------------------------------------------------
export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const fn = searchParams.get('function');
  const maturity = searchParams.get('maturity');
  const smart = searchParams.get('smart');
  const collection = searchParams.get('collection');
  const q = searchParams.get('q');

  const provided = [fn, maturity, smart, collection, q].filter((v) => v !== null);
  if (provided.length > 1) {
    return apiError(
      'INVALID_SELECTION',
      'Provide at most one of: function, maturity, smart, collection, q',
      400,
    );
  }

  let condition: SQL | undefined;
  if (fn) {
    condition = eq(libraryProcesses.businessFunction, fn);
  } else if (maturity) {
    if (!(LIBRARY_STATUSES as readonly string[]).includes(maturity)) {
      return apiError(
        'INVALID_MATURITY',
        `maturity must be one of: ${LIBRARY_STATUSES.join(', ')}`,
        400,
      );
    }
    condition = eq(libraryProcesses.status, maturity as (typeof LIBRARY_STATUSES)[number]);
  } else if (smart) {
    if (smart !== 'has_workflow') {
      return apiError('INVALID_SMART', 'smart must be: has_workflow', 400);
    }
    condition = hasWorkflowCondition();
  } else if (collection) {
    if (!/^[0-9a-f-]{36}$/i.test(collection)) {
      return apiError('INVALID_COLLECTION', 'collection must be a uuid', 400);
    }
    condition = sql`EXISTS (
      SELECT 1 FROM ${knowledgeCollectionItems}
      WHERE ${knowledgeCollectionItems.collectionId} = ${collection}
        AND ${knowledgeCollectionItems.libraryProcessId} = ${libraryProcesses.id}
    )`;
  } else if (q) {
    const pattern = `%${q.trim()}%`;
    condition = or(
      ilike(libraryProcesses.name, pattern),
      ilike(libraryProcesses.goal, pattern),
      ilike(libraryProcesses.summary, pattern),
    );
  }

  // Section 1: processes in the selection
  const processRows = await db
    .select({
      id: libraryProcesses.id,
      name: libraryProcesses.name,
      businessFunction: libraryProcesses.businessFunction,
      functionLabel: businessFunctions.label,
      status: libraryProcesses.status,
      depthScore: libraryProcesses.depthScore,
      timesApplied: libraryProcesses.timesApplied,
      timesSucceeded: libraryProcesses.timesSucceeded,
      updatedAt: libraryProcesses.updatedAt,
      sourceSubmissionId: libraryProcesses.sourceSubmissionId,
      n8nWorkflowId: libraryProcesses.n8nWorkflowId,
    })
    .from(libraryProcesses)
    .leftJoin(businessFunctions, eq(libraryProcesses.businessFunction, businessFunctions.id))
    .where(condition)
    .orderBy(desc(libraryProcesses.updatedAt));

  const processIds = processRows.map((p) => p.id);

  // Section 2: workflows — latest artifact per spec for processes in the
  // selection (plus the process-level n8n_workflow_id as fallback link).
  let workflows: Array<{
    libraryProcessId: string;
    specId: string;
    artifactId: string;
    name: string;
    latestVersion: number;
    valid: boolean | null;
    n8nWorkflowId: string | null;
    generatedAt: Date;
  }> = [];
  if (processIds.length > 0) {
    const artifactRows = await db
      .select({
        libraryProcessId: workflowSpecs.libraryProcessId,
        specId: workflowSpecs.id,
        artifactId: workflowArtifacts.id,
        version: workflowArtifacts.version,
        validation: workflowArtifacts.validation,
        artifactN8nId: workflowArtifacts.n8nWorkflowId,
        createdAt: workflowArtifacts.createdAt,
      })
      .from(workflowSpecs)
      .innerJoin(workflowArtifacts, eq(workflowArtifacts.specId, workflowSpecs.id))
      .where(inArray(workflowSpecs.libraryProcessId, processIds))
      .orderBy(desc(workflowArtifacts.version));

    const processById = new Map(processRows.map((p) => [p.id, p]));
    const latestBySpec = new Map<string, (typeof artifactRows)[number]>();
    for (const row of artifactRows) {
      if (!latestBySpec.has(row.specId)) latestBySpec.set(row.specId, row);
    }
    workflows = [...latestBySpec.values()].map((row) => {
      const proc = processById.get(row.libraryProcessId);
      const validation = row.validation as { valid?: boolean } | null;
      return {
        libraryProcessId: row.libraryProcessId,
        specId: row.specId,
        artifactId: row.artifactId,
        name: proc?.name ?? 'Unknown process',
        latestVersion: row.version,
        valid: typeof validation?.valid === 'boolean' ? validation.valid : null,
        n8nWorkflowId: row.artifactN8nId ?? proc?.n8nWorkflowId ?? null,
        generatedAt: row.createdAt,
      };
    });
  }

  // Section 3: distinct source videos behind the selection's processes
  let sources: Array<{
    submissionId: string;
    title: string | null;
    channelName: string | null;
    processCount: number;
    processIds: string[];
  }> = [];
  if (processRows.length > 0) {
    const bySubmission = new Map<string, string[]>();
    for (const p of processRows) {
      const list = bySubmission.get(p.sourceSubmissionId) ?? [];
      list.push(p.id);
      bySubmission.set(p.sourceSubmissionId, list);
    }
    const docs = await db
      .select({
        submissionId: sourceDocuments.submissionId,
        title: sourceDocuments.title,
        channelName: sourceDocuments.channelName,
      })
      .from(sourceDocuments)
      .where(inArray(sourceDocuments.submissionId, [...bySubmission.keys()]));
    const docBySubmission = new Map<string, (typeof docs)[number]>();
    for (const doc of docs) {
      if (!docBySubmission.has(doc.submissionId)) docBySubmission.set(doc.submissionId, doc);
    }
    sources = [...bySubmission.entries()].map(([submissionId, ids]) => {
      const doc = docBySubmission.get(submissionId);
      return {
        submissionId,
        title: doc?.title ?? null,
        channelName: doc?.channelName ?? null,
        processCount: ids.length,
        processIds: ids,
      };
    });
    sources.sort((a, b) => b.processCount - a.processCount);
  }

  return Response.json({
    processes: processRows,
    workflows,
    sources,
    totals: {
      processes: processRows.length,
      workflows: workflows.length,
      sources: sources.length,
    },
  });
}
