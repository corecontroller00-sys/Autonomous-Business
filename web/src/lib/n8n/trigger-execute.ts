import { buildExecutePrompt } from '@/lib/prompts/build/execute';
import { triggerClaudePhase } from './webhook-client';

/** Trigger EXECUTE (simulated) via the generic Claude Phase Runner. */
export async function triggerExecuteWorkflow(params: {
  executionLogId: string;
  playbookId: string;
  submissionId: string;
}): Promise<boolean> {
  try {
    const prompt = await buildExecutePrompt(params.executionLogId);
    return await triggerClaudePhase({
      phase: 'execute',
      ids: { executionLogId: params.executionLogId },
      prompt,
      passthrough: {
        execution_log_id: params.executionLogId,
        playbook_id: params.playbookId,
        submission_id: params.submissionId,
      },
    });
  } catch (err) {
    console.error(`EXECUTE trigger failed for execution ${params.executionLogId}:`, err);
    return false;
  }
}
