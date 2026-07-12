export async function triggerIngestWorkflow(submission: {
  id: string;
  url: string;
  source: string;
  annotations?: string;
}): Promise<boolean> {
  const webhookUrl = `${process.env.N8N_WEBHOOK_BASE_URL}/webhook/ingest`;
  try {
    const res = await fetch(webhookUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Webhook-Secret': process.env.N8N_WEBHOOK_SECRET!,
      },
      body: JSON.stringify({
        submission_id: submission.id,
        url: submission.url,
        source: submission.source,
        annotations: submission.annotations,
      }),
    });
    if (!res.ok) {
      console.error(`n8n webhook returned ${res.status} for submission ${submission.id}`);
      return false;
    }
    return true;
  } catch (err) {
    // Non-fatal: submission stays 'queued'. Stuck job recovery will pick it up,
    // or the user can manually reprocess via POST /api/submissions/{id}/reprocess.
    console.error(`n8n webhook call failed for submission ${submission.id}:`, err);
    return false;
  }
}
