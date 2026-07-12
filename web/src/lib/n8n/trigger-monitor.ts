import { buildMonitorPrompt } from '@/lib/prompts/build/monitor';
import { triggerClaudePhase } from './webhook-client';

/** Trigger MONITOR via the generic Claude Phase Runner. */
export async function triggerMonitorWorkflow(params: {
  executionLogId: string;
  playbookId: string;
  submissionId: string;
}): Promise<boolean> {
  try {
    const prompt = await buildMonitorPrompt(params.executionLogId);
    return await triggerClaudePhase({
      phase: 'monitor',
      ids: { executionLogId: params.executionLogId },
      prompt,
      passthrough: {
        execution_log_id: params.executionLogId,
        playbook_id: params.playbookId,
        submission_id: params.submissionId,
      },
    });
  } catch (err) {
    console.error(`MONITOR trigger failed for execution ${params.executionLogId}:`, err);
    return false;
  }
}
