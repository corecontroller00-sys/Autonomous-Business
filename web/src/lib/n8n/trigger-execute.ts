export async function triggerExecuteWorkflow(params: {
  executionLogId: string;
  playbookId: string;
  submissionId: string;
}): Promise<boolean> {
  const webhookUrl = `${process.env.N8N_WEBHOOK_BASE_URL}/webhook/execute`;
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
        `n8n execute webhook returned ${res.status} for execution log ${params.executionLogId}`,
      );
      return false;
    }
    return true;
  } catch (err) {
    // Non-fatal: execution can be retried manually.
    console.error(
      `n8n execute webhook call failed for execution log ${params.executionLogId}:`,
      err,
    );
    return false;
  }
}
