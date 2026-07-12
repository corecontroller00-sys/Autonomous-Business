import { NextRequest } from 'next/server';
import { apiError } from '@/lib/api/errors';
import { runTick } from '@/lib/scheduler/tick';

/**
 * Pipeline heartbeat endpoint. Invoked by the n8n "Pipeline Heartbeat"
 * Schedule workflow every 5 minutes (or manually / by Windows Task Scheduler
 * as a fallback). Auth: X-Scheduler-Secret.
 */
export async function POST(req: NextRequest) {
  const expected = process.env.SCHEDULER_SECRET;
  if (!expected || req.headers.get('x-scheduler-secret') !== expected) {
    return apiError('UNAUTHORIZED', 'Invalid or missing scheduler secret', 401);
  }

  let trigger = 'manual';
  try {
    const body = await req.json();
    if (typeof body?.trigger === 'string') trigger = body.trigger;
  } catch {
    // empty body is fine
  }

  const summary = await runTick(trigger);
  return Response.json(summary);
}
