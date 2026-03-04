export interface ApiErrorResponse {
  error: {
    code: string;
    message: string;
    details?: Record<string, unknown>;
  };
}

export function apiError(
  code: string,
  message: string,
  status: number,
  details?: Record<string, unknown>,
): Response {
  const body: ApiErrorResponse = { error: { code, message, ...(details ? { details } : {}) } };
  return Response.json(body, { status });
}
