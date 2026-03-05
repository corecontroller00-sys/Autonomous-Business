export async function triggerAnalyzeWorkflow(params: {
  ideaModelId: string;
  frameworkVariant: string;
}): Promise<void> {
  const webhookUrl = `${process.env.N8N_WEBHOOK_BASE_URL}/webhook/analyze`;
  try {
    const res = await fetch(webhookUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Webhook-Secret': process.env.N8N_WEBHOOK_SECRET!,
      },
      body: JSON.stringify({
        idea_model_id: params.ideaModelId,
        framework_variant: params.frameworkVariant,
      }),
    });
    if (!res.ok) {
      console.error(`n8n analyze webhook returned ${res.status} for idea_model ${params.ideaModelId}`);
    }
  } catch (err) {
    // Non-fatal: idea_model stays 'queued'. Stuck job recovery will pick it up,
    // or the user can manually trigger via POST /api/idea-models/{id}/analyze.
    console.error(`n8n analyze webhook call failed for idea_model ${params.ideaModelId}:`, err);
  }
}

export async function triggerProcessAnalyzeWorkflow(params: {
  processId: string;
  submissionId: string;
  category: string;
}): Promise<boolean> {
  const webhookUrl = `${process.env.N8N_WEBHOOK_BASE_URL}/webhook/analyze`;
  try {
    const res = await fetch(webhookUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Webhook-Secret': process.env.N8N_WEBHOOK_SECRET!,
      },
      body: JSON.stringify({
        process_id: params.processId,
        submission_id: params.submissionId,
        framework_variant: params.category,
      }),
    });
    if (!res.ok) {
      console.error(`n8n analyze webhook returned ${res.status} for process ${params.processId}`);
      return false;
    }
    return true;
  } catch (err) {
    console.error(`n8n analyze webhook call failed for process ${params.processId}:`, err);
    return false;
  }
}
