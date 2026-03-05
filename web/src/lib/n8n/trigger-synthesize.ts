export async function triggerSynthesizeWorkflow(params: {
  submissionId: string;
  // The n8n workflow will fetch all needed data from the DB
}): Promise<boolean> {
  const webhookUrl = `${process.env.N8N_WEBHOOK_BASE_URL}/webhook/synthesize`;
  try {
    const res = await fetch(webhookUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Webhook-Secret': process.env.N8N_WEBHOOK_SECRET!,
      },
      body: JSON.stringify({
        submission_id: params.submissionId,
      }),
    });
    if (!res.ok) {
      console.error(`n8n webhook returned ${res.status} for submission ${params.submissionId}`);
      return false;
    }
    return true;
  } catch (err) {
    // Non-fatal: synthesize phase can be retried manually.
    console.error(`n8n synthesize webhook call failed for submission ${params.submissionId}:`, err);
    return false;
  }
}
