import {
  getPhaseConfig,
  resolveCallbackPath,
  type PhaseName,
} from './phase-config';

const WEBHOOK_TIMEOUT_MS = 15_000;

/**
 * Base URL the n8n container uses to reach this app for callbacks.
 * host.docker.internal resolves to the Windows host from inside Docker.
 */
export function appCallbackBaseUrl(): string {
  return (
    process.env.APP_CALLBACK_BASE_URL ?? 'http://host.docker.internal:3000'
  );
}

/**
 * Low-level n8n webhook POST with a hard timeout. All n8n webhooks are
 * responseMode "onReceived", so a response should arrive in well under 15s;
 * anything slower means n8n is down or wedged and the caller should treat
 * the trigger as failed (and revert any claimed state).
 */
export async function postWebhook(
  webhookPath: string,
  body: Record<string, unknown>,
  label: string,
): Promise<boolean> {
  const webhookUrl = `${process.env.N8N_WEBHOOK_BASE_URL}/webhook/${webhookPath}`;
  try {
    const res = await fetch(webhookUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Webhook-Secret': process.env.N8N_WEBHOOK_SECRET ?? '',
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(WEBHOOK_TIMEOUT_MS),
    });
    if (!res.ok) {
      console.error(`n8n webhook ${webhookPath} returned ${res.status} (${label})`);
      return false;
    }
    return true;
  } catch (err) {
    console.error(`n8n webhook ${webhookPath} call failed (${label}):`, err);
    return false;
  }
}

export interface ClaudePhaseTrigger {
  phase: Exclude<PhaseName, 'ingest'>;
  /** Ids used to resolve the callback path template and passed through to the callback. */
  ids: Record<string, string>;
  /** Fully built prompt text (the app owns prompt construction). */
  prompt: string;
  /** Extra fields the parse node must pass through to the callback payload. */
  passthrough?: Record<string, unknown>;
}

/**
 * Trigger the generic n8n "Claude Phase Runner" workflow. The runner writes
 * the prompt to the shared volume, invokes claude-phase.sh over SSH with the
 * per-phase max-turns/timeout/model, parses the output, and POSTs it to
 * callback_url with the X-Callback-Secret header.
 */
export async function triggerClaudePhase(t: ClaudePhaseTrigger): Promise<boolean> {
  const cfg = getPhaseConfig(t.phase);
  const callbackUrl = `${appCallbackBaseUrl()}${resolveCallbackPath(t.phase, t.ids)}`;
  const runId = `${t.phase}_${Object.values(t.ids)[0] ?? 'run'}_${Date.now()}`;
  return postWebhook(
    cfg.webhookPath,
    {
      phase: t.phase,
      run_id: runId,
      prompt_base64: Buffer.from(t.prompt, 'utf-8').toString('base64'),
      max_turns: cfg.maxTurns,
      timeout_seconds: cfg.timeoutSeconds,
      model: cfg.model,
      callback_url: callbackUrl,
      callback_secret: process.env.N8N_CALLBACK_SECRET ?? '',
      id_passthrough: { ...t.ids, ...t.passthrough },
    },
    `${t.phase} ${JSON.stringify(t.ids)}`,
  );
}
