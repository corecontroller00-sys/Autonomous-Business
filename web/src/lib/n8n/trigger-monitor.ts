export async function triggerMonitorWorkflow(params: {
  executionLogId: string;
  playbookId: string;
  submissionId: string;
}): Promise<boolean> {
  const webhookUrl = `${process.env.N8N_WEBHOOK_BASE_URL}/webhook/monitor`;
  try {
    const res = await fetch(webhookUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Webhook-Secret': process.env.N8N_WEBHOOK_SECRET!,
      },
      body: JSON.stringify({
        execution_log_id: params.executionLogId,
        playbook_id: params.playbookId,
        submission_id: params.submissionId,
      }),
    });
    if (!res.ok) {
      console.error(
        `n8n monitor webhook returned ${res.status} for execution log ${params.executionLogId}`,
      );
      return false;
    }
    return true;
  } catch (err) {
    // Non-fatal: monitoring can be retried manually.
    console.error(
      `n8n monitor webhook call failed for execution log ${params.executionLogId}:`,
      err,
    );
    return false;
  }
}
