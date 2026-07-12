/**
 * Shared helpers for app-side pipeline prompt builders.
 *
 * These builders replace the "Build ... Prompt" Code nodes that used to live
 * inside the n8n workflows (see web/scripts/create-pipeline-workflows.mjs and
 * friends). The app now constructs the full prompt text and ships it to n8n
 * base64-encoded via triggerClaudePhase (web/src/lib/n8n/webhook-client.ts).
 */

/** Standard instruction line used by the phases that expect a bare JSON object back. */
export const JSON_ONLY_HEADER = 'Return ONLY a JSON object (no markdown fences):';

/** Throw a descriptive error when a required entity was not found. */
export function requireFound<T>(value: T | undefined | null, message: string): T {
  if (value === undefined || value === null) {
    throw new Error(message);
  }
  return value;
}

/** Resolve a required id from the dispatcher's ids bag. */
export function requireId(
  ids: Record<string, string>,
  key: string,
  phase: string,
): string {
  const value = ids[key];
  if (!value) {
    throw new Error(`Missing id "${key}" for ${phase} prompt builder`);
  }
  return value;
}

/** Render a jsonb value that should be a string array; empty/invalid → fallback. */
export function joinJsonArray(value: unknown, separator: string): string | null {
  if (Array.isArray(value) && value.length > 0) {
    return value.map((v) => String(v)).join(separator);
  }
  return null;
}
