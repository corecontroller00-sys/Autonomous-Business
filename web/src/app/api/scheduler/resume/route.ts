import { NextRequest } from 'next/server';
import { setSetting } from '@/lib/scheduler/settings';

/** Kill switch OFF: resumes autopilot, monitoring cadence, and experiments. */
export async function POST(req: NextRequest) {
  let by = 'user';
  try {
    const body = await req.json();
    if (typeof body?.by === 'string') by = body.by;
  } catch {
    // empty body is fine
  }
  await setSetting('autopilot_paused', false, by);
  return Response.json({ ok: true, paused: false });
}
