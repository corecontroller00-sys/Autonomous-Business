import { apiError } from './errors';

/**
 * Verify the shared secret on inbound n8n → app callback requests.
 *
 * Returns `null` when the request is allowed, or a 401 Response to return
 * from the route handler.
 *
 * Rollout behavior: when N8N_CALLBACK_SECRET is not set in the environment,
 * verification is skipped with a console warning so that deploys don't break
 * in-flight runs before the n8n workflows send the header.
 */
export function requireCallbackSecret(req: Request): Response | null {
  const expected = process.env.N8N_CALLBACK_SECRET;
  if (!expected) {
    console.warn(
      'N8N_CALLBACK_SECRET not set — inbound callback auth is disabled',
    );
    return null;
  }
  const provided = req.headers.get('x-callback-secret');
  if (provided !== expected) {
    return apiError('UNAUTHORIZED', 'Invalid or missing callback secret', 401);
  }
  return null;
}
