export async function triggerDiagnoseWorkflow(params: {
  submissionId: string;
  performanceReportId: string;
  executionLogId: string;
}): Promise<boolean> {
  const webhookUrl = `${process.env.N8N_WEBHOOK_BASE_URL}/webhook/diagnose`;
  try {
    const res = await fetch(webhookUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Webhook-Secret': process.env.N8N_WEBHOOK_SECRET!,
      },
      body: JSON.stringify({
        submission_id: params.submissionId,
        performance_report_id: params.performanceReportId,
        execution_log_id: params.executionLogId,
      }),
    });
    if (!res.ok) {
      console.error(
        `n8n diagnose webhook returned ${res.status} for submission ${params.submissionId}`,
      );
      return false;
    }
    return true;
  } catch (err) {
    console.error(
      `n8n diagnose webhook call failed for submission ${params.submissionId}:`,
      err,
    );
    return false;
  }
}
