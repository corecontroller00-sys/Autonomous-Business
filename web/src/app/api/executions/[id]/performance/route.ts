import { NextRequest } from 'next/server';
import { eq, asc } from 'drizzle-orm';
import { db } from '@/lib/db/connection';
import {
  executionLogs,
  performanceReports,
  performanceMetrics,
  qualitativeSignals,
  slowBurnIndicators,
} from '@/lib/db/schema';
import { apiError } from '@/lib/api/errors';

// ---------------------------------------------------------------------------
// GET /api/executions/[id]/performance — get performance report for an execution
// ---------------------------------------------------------------------------
export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;

  // 1. Verify execution log exists
  const [execLog] = await db
    .select()
    .from(executionLogs)
    .where(eq(executionLogs.id, id))
    .limit(1);

  if (!execLog) return apiError('NOT_FOUND', 'Execution log not found', 404);

  // 2. Fetch performance reports for this execution log
  const reports = await db
    .select()
    .from(performanceReports)
    .where(eq(performanceReports.executionLogId, id))
    .orderBy(asc(performanceReports.createdAt));

  if (reports.length === 0) {
    return apiError('NOT_FOUND', 'No performance reports found for this execution', 404);
  }

  // 3. For each report, fetch metrics, signals, and indicators in parallel
  const enrichedReports = await Promise.all(
    reports.map(async (report) => {
      const [metrics, signals, indicators] = await Promise.all([
        db
          .select()
          .from(performanceMetrics)
          .where(eq(performanceMetrics.reportId, report.id)),
        db
          .select()
          .from(qualitativeSignals)
          .where(eq(qualitativeSignals.reportId, report.id)),
        db
          .select()
          .from(slowBurnIndicators)
          .where(eq(slowBurnIndicators.reportId, report.id)),
      ]);

      return {
        ...report,
        metrics,
        signals,
        indicators,
      };
    }),
  );

  return Response.json(enrichedReports);
}
