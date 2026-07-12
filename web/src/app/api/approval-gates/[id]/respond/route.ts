import { NextRequest } from 'next/server';
import { apiError } from '@/lib/api/errors';
import { respondToGate, type GateAction } from '@/lib/orchestrator/gate-response';

const ERROR_STATUS: Record<string, number> = {
  INVALID_ACTION: 400,
  NOT_FOUND: 404,
  ALREADY_RESPONDED: 400,
  EXPIRED: 400,
};

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;

  let body: {
    action: GateAction;
    response?: Record<string, unknown>;
    responded_by?: string;
  };
  try {
    body = await req.json();
  } catch {
    return apiError('INVALID_BODY', 'Request body must be valid JSON', 400);
  }

  const result = await respondToGate({
    gateId: id,
    action: body.action,
    respondedBy: body.responded_by,
    response: body.response,
  });

  if (!result.ok) {
    return apiError(result.code, result.message, ERROR_STATUS[result.code] ?? 400);
  }

  return Response.json({
    ok: true,
    status: result.status,
    ...(result.nextAction ? { nextAction: result.nextAction } : {}),
  });
}
