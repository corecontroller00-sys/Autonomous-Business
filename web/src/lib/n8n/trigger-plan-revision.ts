import { buildPlanRevisionPrompt } from '@/lib/prompts/build/plan-revision';
import { triggerClaudePhase } from './webhook-client';

/** Trigger PLAN REVISION via the generic Claude Phase Runner. */
export async function triggerPlanRevisionWorkflow(params: {
  submissionId: string;
  playbookId: string;
  projectId: string;
  revisionId: string;
}): Promise<boolean> {
  try {
    const prompt = await buildPlanRevisionPrompt(params.revisionId);
    return await triggerClaudePhase({
      phase: 'plan_revision',
      ids: { revisionId: params.revisionId },
      prompt,
      passthrough: {
        revision_id: params.revisionId,
        playbook_id: params.playbookId,
        project_id: params.projectId,
        submission_id: params.submissionId,
      },
    });
  } catch (err) {
    console.error(`PLAN REVISION trigger failed for revision ${params.revisionId}:`, err);
    return false;
  }
}
