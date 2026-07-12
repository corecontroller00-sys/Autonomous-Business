import { eq } from 'drizzle-orm';
import { db } from '@/lib/db/connection';
import {
  libraryProcesses,
  workflowSpecs,
  type LibraryProcess,
  type WorkflowSpecRow,
} from '@/lib/db/schema';
import { buildDefaultSpec } from './spec';
import { workflowSpecSchema, type WorkflowSpec } from './types';

export interface LoadedSpec {
  process: LibraryProcess;
  /** Saved row, or null when the spec has never been persisted (default). */
  specRow: WorkflowSpecRow | null;
  /** Parsed spec — saved one when present/valid, otherwise a fresh default. */
  spec: WorkflowSpec;
}

/**
 * Load a library process and its workflow spec. When no spec row exists (or
 * a stored spec no longer parses), a default spec is derived from the
 * process contentSnapshot — NOT persisted; persistence happens on first PUT
 * or at generate time.
 */
export async function loadProcessAndSpec(
  libraryProcessId: string,
): Promise<LoadedSpec | null> {
  const [process] = await db
    .select()
    .from(libraryProcesses)
    .where(eq(libraryProcesses.id, libraryProcessId))
    .limit(1);
  if (!process) return null;

  const [specRow] = await db
    .select()
    .from(workflowSpecs)
    .where(eq(workflowSpecs.libraryProcessId, libraryProcessId))
    .limit(1);

  if (specRow) {
    const parsed = workflowSpecSchema.safeParse(specRow.spec);
    if (parsed.success) {
      return { process, specRow, spec: parsed.data };
    }
    console.warn(
      `Stored workflow spec ${specRow.id} no longer parses — serving a rebuilt default`,
    );
    return { process, specRow, spec: buildDefaultSpec(process) };
  }

  return { process, specRow: null, spec: buildDefaultSpec(process) };
}

/** Insert-or-update the one spec row for a library process. */
export async function upsertSpec(
  libraryProcessId: string,
  spec: WorkflowSpec,
  updatedBy: string,
): Promise<WorkflowSpecRow> {
  const [row] = await db
    .insert(workflowSpecs)
    .values({ libraryProcessId, spec, updatedBy })
    .onConflictDoUpdate({
      target: workflowSpecs.libraryProcessId,
      set: { spec, updatedBy, updatedAt: new Date() },
    })
    .returning();
  return row;
}
