import { buildResearchPrompt } from '@/lib/prompts/build/research';
import { triggerClaudePhase } from './webhook-client';

/**
 * Trigger RESEARCH via the generic Claude Phase Runner. The prompt builder
 * selects the open gaps itself (top-severity, capped, library-resolved gaps
 * excluded by status); the `gaps` param is kept for call-site compatibility
 * and audit context but no longer shapes the prompt.
 */
export async function triggerResearchWorkflow(params: {
  submissionId: string;
  gaps: Array<{
    id: string;
    stage: string;
    description: string;
    severity: number;
    researchability: string;
  }>;
}): Promise<boolean> {
  try {
    const prompt = await buildResearchPrompt(params.submissionId);
    return await triggerClaudePhase({
      phase: 'research',
      ids: { submissionId: params.submissionId },
      prompt,
      passthrough: { submission_id: params.submissionId },
    });
  } catch (err) {
    console.error(`RESEARCH trigger failed for submission ${params.submissionId}:`, err);
    return false;
  }
}
