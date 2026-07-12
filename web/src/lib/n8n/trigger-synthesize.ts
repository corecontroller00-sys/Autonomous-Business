import { buildSynthesizePrompt } from '@/lib/prompts/build/synthesize';
import { triggerClaudePhase } from './webhook-client';

/** Trigger SYNTHESIZE via the generic Claude Phase Runner (library-injected prompt). */
export async function triggerSynthesizeWorkflow(params: {
  submissionId: string;
}): Promise<boolean> {
  try {
    const prompt = await buildSynthesizePrompt(params.submissionId);
    return await triggerClaudePhase({
      phase: 'synthesize',
      ids: { submissionId: params.submissionId },
      prompt,
      passthrough: { submission_id: params.submissionId },
    });
  } catch (err) {
    console.error(`SYNTHESIZE trigger failed for submission ${params.submissionId}:`, err);
    return false;
  }
}
