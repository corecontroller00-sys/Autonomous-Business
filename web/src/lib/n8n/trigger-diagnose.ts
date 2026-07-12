import { buildDiagnosePrompt } from '@/lib/prompts/build/diagnose';
import { triggerClaudePhase } from './webhook-client';

/** Trigger DIAGNOSE via the generic Claude Phase Runner. */
export async function triggerDiagnoseWorkflow(params: {
  submissionId: string;
  performanceReportId: string;
  executionLogId: string;
}): Promise<boolean> {
  try {
    const prompt = await buildDiagnosePrompt(
      params.executionLogId,
      params.performanceReportId,
    );
    return await triggerClaudePhase({
      phase: 'diagnose',
      ids: { executionLogId: params.executionLogId },
      prompt,
      passthrough: {
        execution_log_id: params.executionLogId,
        performance_report_id: params.performanceReportId,
        submission_id: params.submissionId,
      },
    });
  } catch (err) {
    console.error(`DIAGNOSE trigger failed for execution ${params.executionLogId}:`, err);
    return false;
  }
}
