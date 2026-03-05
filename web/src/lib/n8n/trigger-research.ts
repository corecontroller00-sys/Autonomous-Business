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
  const webhookUrl = `${process.env.N8N_WEBHOOK_BASE_URL}/webhook/research`;
  try {
    const res = await fetch(webhookUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Webhook-Secret': process.env.N8N_WEBHOOK_SECRET!,
      },
      body: JSON.stringify({
        submission_id: params.submissionId,
        gaps: params.gaps,
      }),
    });
    if (!res.ok) {
      console.error(`n8n webhook returned ${res.status} for submission ${params.submissionId}`);
      return false;
    }
    return true;
  } catch (err) {
    // Non-fatal: research phase can be retried manually.
    console.error(`n8n research webhook call failed for submission ${params.submissionId}:`, err);
    return false;
  }
}
