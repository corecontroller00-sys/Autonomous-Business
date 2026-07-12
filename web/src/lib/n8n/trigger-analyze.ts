import { buildAnalyzePrompt } from '@/lib/prompts/build/analyze';
import { triggerClaudePhase } from './webhook-client';

/**
 * Trigger ANALYZE for one process via the generic Claude Phase Runner.
 * The app builds the full prompt (transcript excerpts included); n8n only
 * writes it to the shared volume, runs claude-phase.sh, and calls back.
 */
export async function triggerProcessAnalyzeWorkflow(params: {
  processId: string;
  submissionId: string;
  category: string;
}): Promise<boolean> {
  try {
    const prompt = await buildAnalyzePrompt(params.processId);
    return await triggerClaudePhase({
      phase: 'analyze',
      ids: { processId: params.processId },
      prompt,
      passthrough: {
        process_id: params.processId,
        submission_id: params.submissionId,
      },
    });
  } catch (err) {
    console.error(`ANALYZE trigger failed for process ${params.processId}:`, err);
    return false;
  }
}
