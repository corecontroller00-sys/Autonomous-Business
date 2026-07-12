import { db } from '@/lib/db/connection';
import { projects, revisions, executionPlaybooks } from '@/lib/db/schema';
import { eq } from 'drizzle-orm';

/**
 * Create a project from a submission when its playbook is approved.
 * Returns the existing project if one already exists for this submission.
 */
export async function getOrCreateProject(params: {
  submissionId: string;
  playbookId: string;
  name: string;
}): Promise<{ id: string; isNew: boolean }> {
  // Check if project already exists for this submission
  const [existing] = await db
    .select({ id: projects.id })
    .from(projects)
    .where(eq(projects.submissionId, params.submissionId))
    .limit(1);

  if (existing) {
    return { id: existing.id, isNew: false };
  }

  // Get budget/time from playbook
  const [playbook] = await db
    .select({
      budgetCapUsd: executionPlaybooks.budgetCapUsd,
      timeBudgetDays: executionPlaybooks.timeBudgetDays,
    })
    .from(executionPlaybooks)
    .where(eq(executionPlaybooks.id, params.playbookId))
    .limit(1);

  const [project] = await db
    .insert(projects)
    .values({
      submissionId: params.submissionId,
      name: params.name,
      budgetCapUsd: playbook?.budgetCapUsd ?? null,
      timeBudgetDays: playbook?.timeBudgetDays ?? null,
    })
    .returning();

  return { id: project.id, isNew: true };
}

/**
 * Create a new revision for a project.
 */
export async function createRevision(params: {
  projectId: string;
  playbookId: string;
  parentRevisionId?: string;
  changeSummary?: string;
}): Promise<{ id: string; version: number }> {
  // Get max version for this project
  const existingRevisions = await db
    .select({ version: revisions.version })
    .from(revisions)
    .where(eq(revisions.projectId, params.projectId));

  const maxVersion = existingRevisions.reduce((max, r) => Math.max(max, r.version), 0);
  const nextVersion = maxVersion + 1;

  const [revision] = await db
    .insert(revisions)
    .values({
      projectId: params.projectId,
      playbookId: params.playbookId,
      version: nextVersion,
      parentRevisionId: params.parentRevisionId ?? null,
      status: 'draft',
      changeSummary: params.changeSummary ?? null,
    })
    .returning();

  return { id: revision.id, version: nextVersion };
}
