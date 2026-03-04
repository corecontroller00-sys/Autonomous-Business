'use client';

import { useEffect, useState, useCallback } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';

// ─── Types ────────────────────────────────────────────────────────────────────

type SubmissionStatus =
  | 'pending_validation' | 'queued' | 'processing' | 'ingested'
  | 'pending_review' | 'approved' | 'rejected' | 'unprocessable' | 'failed';

type AnalyzeStatus = 'pending' | 'queued' | 'processing' | 'completed' | 'failed';
type PipelineStage = 'ingest' | 'analyze' | 'research' | 'synthesize' | 'execute' | 'monitor' | 'diagnose' | 'iterate';

interface GapReportSummary {
  gapReportId: string;
  completenessScore: number;
  gapCount: number;
  iteration: number;
}

interface GapData {
  id: string;
  stage: string;
  description: string;
  severity: number;
  researchability: string;
  status: string;
  addedBy: string;
  dependencies: string[];
}

interface GapReportFull {
  id: string;
  frameworkVariant: string;
  completenessScore: number;
  iteration: number;
  analysisNotes: string | null;
  gaps: GapData[];
  summary: {
    total: number;
    blocking: number;
    critical: number;
    degrading: number;
    suboptimal: number;
    cosmetic: number;
  };
}

interface ProcessStep {
  id: string;
  stepNumber: number;
  description: string;
  category: string | null;
  citationTimestampStart: string | null;
  citationTimestampEnd: string | null;
  citationQuote: string | null;
  confidence: string | null;
}

interface Metric {
  id: string;
  metricName: string;
  value: string;
  citation: string | null;
  verified: boolean | null;
}

interface Tool {
  id: string;
  toolName: string;
}

interface Assumption {
  id: string;
  statement: string;
  riskLevel: 'high' | 'medium' | 'low';
  yourContext: string | null;
}

interface CategoryTag {
  id: string;
  tag: string;
}

interface IdeaModel {
  id: string;
  ideaNumber: number;
  totalIdeasInSource: number;
  businessModelType: string;
  classificationConfidence: string | null;
  summary: string | null;
  timeSensitivity: string | null;
  marketWindowDeadline: string | null;
  pipelineStage: PipelineStage;
  analyzeStatus: AnalyzeStatus;
  analyzeStartedAt: string | null;
  claimedProcessSteps: ProcessStep[];
  claimedMetrics: Metric[];
  toolsMentioned: Tool[];
  assumptions: Assumption[];
  categoryTags: CategoryTag[];
  gapReportSummary: GapReportSummary | null;
}

interface Submission {
  id: string;
  url: string;
  status: SubmissionStatus;
  source: string;
  statusReason: string | null;
  submittedAt: string;
  processingStartedAt: string | null;
  processingCompletedAt: string | null;
  retryCount: number;
  ideaModels: IdeaModel[];
}

// ─── Log Types ────────────────────────────────────────────────────────────────

interface AuditEntry {
  id: string;
  eventType: string;
  actor: string | null;
  oldValue: Record<string, string> | null;
  newValue: Record<string, string> | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
}

interface WorkflowRun {
  id: string;
  n8nExecutionId: string;
  status: string;
  startedAt: string;
  completedAt: string | null;
  errorMessage: string | null;
}

interface ApiCallEntry {
  id: string;
  serviceName: string;
  operation: string;
  requestDurationMs: number | null;
  estimatedCostUsd: string | null;
  success: boolean;
  errorMessage: string | null;
  createdAt: string;
}

interface LogsData {
  auditLog: AuditEntry[];
  workflowRuns: WorkflowRun[];
  apiCalls: ApiCallEntry[];
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

const STATUS_COLORS: Record<SubmissionStatus, string> = {
  pending_validation: 'bg-gray-100 text-gray-700',
  queued: 'bg-blue-100 text-blue-700',
  processing: 'bg-yellow-100 text-yellow-700',
  ingested: 'bg-green-100 text-green-700',
  pending_review: 'bg-purple-100 text-purple-700',
  approved: 'bg-green-200 text-green-800',
  rejected: 'bg-red-100 text-red-700',
  unprocessable: 'bg-orange-100 text-orange-700',
  failed: 'bg-red-200 text-red-800',
};

const RISK_COLORS = {
  high: 'bg-red-100 text-red-700',
  medium: 'bg-yellow-100 text-yellow-700',
  low: 'bg-green-100 text-green-700',
};

function formatDate(iso: string | null): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleString(undefined, {
    month: 'short', day: 'numeric', year: 'numeric',
    hour: '2-digit', minute: '2-digit',
  });
}

function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString(undefined, {
    hour: '2-digit', minute: '2-digit', second: '2-digit',
  });
}

function formatDuration(startIso: string, endIso: string | null): string {
  if (!endIso) return '—';
  const ms = new Date(endIso).getTime() - new Date(startIso).getTime();
  if (ms < 1000) return `${ms}ms`;
  const s = Math.round(ms / 1000);
  return s >= 60 ? `${Math.floor(s / 60)}m${s % 60}s` : `${s}s`;
}

function formatMs(ms: number | null): string {
  if (ms == null) return '—';
  return ms >= 1000 ? `${(ms / 1000).toFixed(1)}s` : `${ms}ms`;
}

function getElapsedMinutes(startIso: string | null): number | null {
  if (!startIso) return null;
  return Math.floor((Date.now() - new Date(startIso).getTime()) / 60000);
}

const ANALYZE_STATUS_COLORS: Record<AnalyzeStatus, string> = {
  pending: 'bg-gray-100 text-gray-600',
  queued: 'bg-blue-100 text-blue-700',
  processing: 'bg-yellow-100 text-yellow-700',
  completed: 'bg-green-100 text-green-700',
  failed: 'bg-red-100 text-red-700',
};

const PIPELINE_STAGE_COLORS: Record<PipelineStage, string> = {
  ingest: 'bg-slate-100 text-slate-600',
  analyze: 'bg-indigo-100 text-indigo-700',
  research: 'bg-cyan-100 text-cyan-700',
  synthesize: 'bg-violet-100 text-violet-700',
  execute: 'bg-emerald-100 text-emerald-700',
  monitor: 'bg-amber-100 text-amber-700',
  diagnose: 'bg-orange-100 text-orange-700',
  iterate: 'bg-pink-100 text-pink-700',
};

const SEVERITY_COLORS: Record<number, string> = {
  5: 'bg-red-100 text-red-800',
  4: 'bg-orange-100 text-orange-800',
  3: 'bg-yellow-100 text-yellow-800',
  2: 'bg-blue-100 text-blue-700',
  1: 'bg-gray-100 text-gray-600',
};

const SEVERITY_LABELS: Record<number, string> = {
  5: 'Blocking',
  4: 'Critical',
  3: 'Degrading',
  2: 'Suboptimal',
  1: 'Cosmetic',
};

const RESEARCHABILITY_COLORS: Record<string, string> = {
  high: 'bg-green-100 text-green-700',
  medium: 'bg-yellow-100 text-yellow-700',
  low: 'bg-orange-100 text-orange-700',
  experiment_only: 'bg-red-100 text-red-700',
};

// ─── Gap Report Card ──────────────────────────────────────────────────────────

function GapReportCard({ ideaModelId }: { ideaModelId: string }) {
  const [report, setReport] = useState<GapReportFull | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch(`/api/idea-models/${ideaModelId}/gap-report`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data) setReport(data);
        setLoading(false);
      })
      .catch(() => setLoading(false));
  }, [ideaModelId]);

  if (loading) return <p className="text-xs text-muted-foreground">Loading gap report…</p>;
  if (!report) return null;

  const scorePercent = Math.round(report.completenessScore * 100);
  const scoreColor =
    scorePercent >= 80 ? 'bg-green-500' :
    scorePercent >= 60 ? 'bg-yellow-500' :
    scorePercent >= 40 ? 'bg-orange-500' : 'bg-red-500';

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <h4 className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Gap Report</h4>
        <span className="text-xs text-muted-foreground">v{report.iteration}</span>
        <span className="text-xs text-muted-foreground capitalize">{report.frameworkVariant.replace('_', ' ')} framework</span>
      </div>

      {/* Completeness bar */}
      <div className="space-y-1">
        <div className="flex justify-between text-xs">
          <span className="text-muted-foreground">Completeness</span>
          <span className="font-medium">{scorePercent}%</span>
        </div>
        <div className="h-2 bg-muted rounded-full overflow-hidden">
          <div className={`h-full rounded-full transition-all ${scoreColor}`} style={{ width: `${scorePercent}%` }} />
        </div>
      </div>

      {/* Summary counts */}
      <div className="flex flex-wrap gap-2 text-xs">
        <span className="font-medium">{report.summary.total} gaps</span>
        {report.summary.blocking > 0 && <span className="text-red-600">{report.summary.blocking} blocking</span>}
        {report.summary.critical > 0 && <span className="text-orange-600">{report.summary.critical} critical</span>}
        {report.summary.degrading > 0 && <span className="text-yellow-600">{report.summary.degrading} degrading</span>}
        {report.summary.suboptimal > 0 && <span className="text-blue-600">{report.summary.suboptimal} suboptimal</span>}
        {report.summary.cosmetic > 0 && <span className="text-gray-500">{report.summary.cosmetic} cosmetic</span>}
      </div>

      {report.analysisNotes && (
        <p className="text-xs text-muted-foreground italic">{report.analysisNotes}</p>
      )}

      {/* Gaps table */}
      {report.gaps.length > 0 && (
        <div className="rounded-md border overflow-hidden">
          <table className="w-full text-xs">
            <thead className="bg-muted/50">
              <tr>
                <th className="text-left px-3 py-2 font-medium">Sev</th>
                <th className="text-left px-3 py-2 font-medium">Stage</th>
                <th className="text-left px-3 py-2 font-medium">Description</th>
                <th className="text-left px-3 py-2 font-medium">Researchability</th>
                <th className="text-left px-3 py-2 font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {report.gaps.map((gap) => (
                <tr key={gap.id}>
                  <td className="px-3 py-2">
                    <span className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium ${SEVERITY_COLORS[gap.severity] ?? ''}`}>
                      {gap.severity} — {SEVERITY_LABELS[gap.severity]}
                    </span>
                  </td>
                  <td className="px-3 py-2 font-medium whitespace-nowrap">{gap.stage}</td>
                  <td className="px-3 py-2 text-muted-foreground max-w-xs">{gap.description}</td>
                  <td className="px-3 py-2">
                    <span className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium ${RESEARCHABILITY_COLORS[gap.researchability] ?? ''}`}>
                      {gap.researchability.replace('_', ' ')}
                    </span>
                  </td>
                  <td className="px-3 py-2 capitalize">{gap.status.replace('_', ' ')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// ─── Idea Model Card ──────────────────────────────────────────────────────────

function IdeaModelCard({ idea, onAnalyze }: { idea: IdeaModel; onAnalyze?: () => void }) {
  const confidence = idea.classificationConfidence
    ? Math.round(parseFloat(idea.classificationConfidence) * 100)
    : null;

  const [analyzeLoading, setAnalyzeLoading] = useState(false);

  async function handleRunAnalysis() {
    setAnalyzeLoading(true);
    try {
      const res = await fetch(`/api/idea-models/${idea.id}/analyze`, { method: 'POST' });
      if (res.ok && onAnalyze) onAnalyze();
    } finally {
      setAnalyzeLoading(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Summary + pipeline badges */}
      <div>
        <div className="flex flex-wrap gap-2 mb-3">
          <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-slate-100 text-slate-700 capitalize">
            {idea.businessModelType.replace('_', ' ')}
          </span>
          {confidence != null && (
            <span className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-medium ${confidence >= 70 ? 'bg-green-100 text-green-700' : confidence >= 40 ? 'bg-yellow-100 text-yellow-700' : 'bg-red-100 text-red-700'}`}>
              {confidence}% confidence
            </span>
          )}
          {idea.timeSensitivity && (
            <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-blue-50 text-blue-600 capitalize">
              {idea.timeSensitivity.replace('_', ' ')}
            </span>
          )}
          {/* Pipeline stage badge */}
          <span className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-medium ${PIPELINE_STAGE_COLORS[idea.pipelineStage]}`}>
            Stage: {idea.pipelineStage}
          </span>
          {/* Analyze status badge */}
          {idea.analyzeStatus !== 'pending' && (
            <span className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-medium ${ANALYZE_STATUS_COLORS[idea.analyzeStatus]}`}>
              Analysis: {idea.analyzeStatus}
            </span>
          )}
          {/* Gap count badge */}
          {idea.gapReportSummary && (
            <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-indigo-100 text-indigo-700">
              {idea.gapReportSummary.gapCount} gaps ({Math.round(idea.gapReportSummary.completenessScore * 100)}% complete)
            </span>
          )}
        </div>
        {idea.summary && (
          <p className="text-sm leading-relaxed text-foreground">{idea.summary}</p>
        )}

        {/* Run Analysis button + processing elapsed time */}
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {(idea.analyzeStatus === 'pending' || idea.analyzeStatus === 'failed') && (
            <Button size="sm" variant="outline" onClick={handleRunAnalysis} disabled={analyzeLoading}>
              {analyzeLoading ? 'Triggering…' : idea.analyzeStatus === 'failed' ? 'Retry Analysis' : 'Run Analysis'}
            </Button>
          )}
          {idea.analyzeStatus === 'processing' && idea.analyzeStartedAt && (() => {
            const elapsed = getElapsedMinutes(idea.analyzeStartedAt);
            if (elapsed == null) return null;
            const isStale = elapsed >= 5;
            return (
              <span className={`text-xs px-2 py-1 rounded ${isStale ? 'bg-yellow-50 text-yellow-700' : 'bg-blue-50 text-blue-600'}`}>
                Analyzing for {elapsed < 1 ? '<1 min' : `${elapsed}m`}
                {isStale && ' — may be stuck'}
              </span>
            );
          })()}
        </div>
      </div>

      {/* Gap Report (when analysis is completed) */}
      {idea.analyzeStatus === 'completed' && (
        <GapReportCard ideaModelId={idea.id} />
      )}

      {/* Process steps */}
      {idea.claimedProcessSteps.length > 0 && (
        <div>
          <h4 className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-2">Claimed Process</h4>
          <ol className="space-y-3">
            {idea.claimedProcessSteps.map((step) => (
              <li key={step.id} className="flex gap-3">
                <span className="flex-shrink-0 w-6 h-6 rounded-full bg-muted flex items-center justify-center text-xs font-semibold">
                  {step.stepNumber}
                </span>
                <div className="flex-1 min-w-0">
                  <p className="text-sm">{step.description}</p>
                  <div className="flex flex-wrap gap-2 mt-1">
                    {step.category && (
                      <span className="text-xs text-muted-foreground bg-muted px-1.5 py-0.5 rounded capitalize">
                        {step.category.replace('_', ' ')}
                      </span>
                    )}
                    {step.citationTimestampStart && (
                      <span className="text-xs text-muted-foreground font-mono">
                        {step.citationTimestampStart}
                        {step.citationTimestampEnd ? `–${step.citationTimestampEnd}` : ''}
                      </span>
                    )}
                    {step.confidence != null && (
                      <span className="text-xs text-muted-foreground">
                        {Math.round(parseFloat(step.confidence) * 100)}% conf
                      </span>
                    )}
                  </div>
                  {step.citationQuote && (
                    <blockquote className="mt-1 pl-2 border-l-2 border-muted text-xs text-muted-foreground italic">
                      "{step.citationQuote}"
                    </blockquote>
                  )}
                </div>
              </li>
            ))}
          </ol>
        </div>
      )}

      {/* Metrics */}
      {idea.claimedMetrics.length > 0 && (
        <div>
          <h4 className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-2">Claimed Metrics</h4>
          <div className="rounded-md border overflow-hidden">
            <table className="w-full text-sm">
              <thead className="bg-muted/50">
                <tr>
                  <th className="text-left px-3 py-2 text-xs font-medium">Metric</th>
                  <th className="text-left px-3 py-2 text-xs font-medium">Value</th>
                  <th className="text-left px-3 py-2 text-xs font-medium">Citation</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {idea.claimedMetrics.map((m) => (
                  <tr key={m.id}>
                    <td className="px-3 py-2 font-medium capitalize">{m.metricName.replace('_', ' ')}</td>
                    <td className="px-3 py-2">{m.value}</td>
                    <td className="px-3 py-2 text-muted-foreground text-xs">{m.citation ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tools mentioned */}
      {idea.toolsMentioned.length > 0 && (
        <div>
          <h4 className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-2">Tools Mentioned</h4>
          <div className="flex flex-wrap gap-1.5">
            {idea.toolsMentioned.map((t) => (
              <Badge key={t.id} variant="outline" className="text-xs">{t.toolName}</Badge>
            ))}
          </div>
        </div>
      )}

      {/* Assumptions */}
      {idea.assumptions.length > 0 && (
        <div>
          <h4 className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-2">Assumptions</h4>
          <div className="space-y-2">
            {idea.assumptions.map((a) => (
              <div key={a.id} className="rounded-md border p-3 space-y-1">
                <div className="flex items-start gap-2">
                  <span className={`flex-shrink-0 mt-0.5 px-1.5 py-0.5 rounded text-xs font-medium ${RISK_COLORS[a.riskLevel]}`}>
                    {a.riskLevel}
                  </span>
                  <p className="text-sm">{a.statement}</p>
                </div>
                {a.yourContext && (
                  <p className="text-xs text-muted-foreground pl-10">{a.yourContext}</p>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Category tags */}
      {idea.categoryTags.length > 0 && (
        <div>
          <h4 className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-2">Tags</h4>
          <div className="flex flex-wrap gap-1.5">
            {idea.categoryTags.map((t) => (
              <Badge key={t.id} variant="secondary" className="text-xs">{t.tag}</Badge>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

// ─── Execution Log ───────────────────────────────────────────────────────────

function ExecutionLog({ logs, defaultOpen }: { logs: LogsData; defaultOpen: boolean }) {
  const { auditLog: audit, workflowRuns, apiCalls } = logs;
  const hasContent = audit.length > 0 || workflowRuns.length > 0 || apiCalls.length > 0;

  if (!hasContent) return null;

  return (
    <details open={defaultOpen || undefined}>
      <summary className="cursor-pointer text-sm font-semibold select-none py-2 hover:text-foreground text-muted-foreground">
        Execution Log
      </summary>

      <div className="space-y-4 mt-2">
        {/* Workflow Runs */}
        {workflowRuns.length > 0 && (
          <Card>
            <CardHeader className="py-3 px-4">
              <CardTitle className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Workflow Runs</CardTitle>
            </CardHeader>
            <CardContent className="px-4 pb-3 pt-0">
              <div className="rounded-md border overflow-hidden">
                <table className="w-full text-xs">
                  <thead className="bg-muted/50">
                    <tr>
                      <th className="text-left px-3 py-1.5 font-medium">Status</th>
                      <th className="text-left px-3 py-1.5 font-medium">Execution</th>
                      <th className="text-left px-3 py-1.5 font-medium">Duration</th>
                      <th className="text-left px-3 py-1.5 font-medium">Error</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {workflowRuns.map((run) => (
                      <tr key={run.id}>
                        <td className="px-3 py-1.5">
                          <Badge
                            variant="outline"
                            className={`text-[10px] ${run.status === 'success' ? 'border-green-300 text-green-700 bg-green-50' : run.status === 'error' ? 'border-red-300 text-red-700 bg-red-50' : 'border-yellow-300 text-yellow-700 bg-yellow-50'}`}
                          >
                            {run.status}
                          </Badge>
                        </td>
                        <td className="px-3 py-1.5 font-mono text-muted-foreground">exec:{run.n8nExecutionId}</td>
                        <td className="px-3 py-1.5 text-muted-foreground">{formatDuration(run.startedAt, run.completedAt)}</td>
                        <td className="px-3 py-1.5 text-red-600 truncate max-w-[200px]" title={run.errorMessage ?? undefined}>
                          {run.errorMessage ?? '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>
        )}

        {/* API Costs */}
        {apiCalls.length > 0 && (
          <Card>
            <CardHeader className="py-3 px-4">
              <CardTitle className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">API Costs</CardTitle>
            </CardHeader>
            <CardContent className="px-4 pb-3 pt-0">
              <div className="rounded-md border overflow-hidden">
                <table className="w-full text-xs">
                  <thead className="bg-muted/50">
                    <tr>
                      <th className="text-left px-3 py-1.5 font-medium">Service</th>
                      <th className="text-left px-3 py-1.5 font-medium">Operation</th>
                      <th className="text-left px-3 py-1.5 font-medium">Duration</th>
                      <th className="text-left px-3 py-1.5 font-medium">Cost</th>
                      <th className="text-left px-3 py-1.5 font-medium">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {apiCalls.map((call) => (
                      <tr key={call.id}>
                        <td className="px-3 py-1.5 font-medium">{call.serviceName}</td>
                        <td className="px-3 py-1.5 text-muted-foreground">{call.operation}</td>
                        <td className="px-3 py-1.5 text-muted-foreground">{formatMs(call.requestDurationMs)}</td>
                        <td className="px-3 py-1.5 font-mono">
                          {call.estimatedCostUsd ? `$${parseFloat(call.estimatedCostUsd).toFixed(4)}` : '$0'}
                        </td>
                        <td className="px-3 py-1.5">
                          {call.success ? (
                            <span className="text-green-600">ok</span>
                          ) : (
                            <span className="text-red-600" title={call.errorMessage ?? undefined}>error</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>
        )}

        {/* Audit Trail */}
        {audit.length > 0 && (
          <Card>
            <CardHeader className="py-3 px-4">
              <CardTitle className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Audit Trail</CardTitle>
            </CardHeader>
            <CardContent className="px-4 pb-3 pt-0">
              <div className="space-y-1">
                {audit.map((entry) => {
                  const oldStatus = entry.oldValue?.status;
                  const newStatus = entry.newValue?.status;
                  const isError = newStatus === 'failed' || newStatus === 'unprocessable';
                  return (
                    <div
                      key={entry.id}
                      className={`flex items-center gap-3 text-xs py-1 ${isError ? 'text-red-600' : 'text-muted-foreground'}`}
                    >
                      <span className="font-mono flex-shrink-0 w-[70px]">{formatTime(entry.createdAt)}</span>
                      <span className="flex-1 min-w-0">
                        {oldStatus && newStatus ? (
                          <>
                            <span className="font-medium">{oldStatus}</span>
                            {' → '}
                            <span className="font-medium">{newStatus}</span>
                          </>
                        ) : (
                          <span className="font-medium">{entry.eventType}</span>
                        )}
                        {entry.actor && (
                          <span className="text-muted-foreground ml-2">by {entry.actor}</span>
                        )}
                      </span>
                    </div>
                  );
                })}
              </div>
            </CardContent>
          </Card>
        )}
      </div>
    </details>
  );
}

// ─── Main Page ────────────────────────────────────────────────────────────────

export default function SubmissionDetailPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();

  const [submission, setSubmission] = useState<Submission | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);

  // Review state
  const [showRejectReason, setShowRejectReason] = useState(false);
  const [rejectReason, setRejectReason] = useState('');
  const [reviewLoading, setReviewLoading] = useState(false);

  // Reprocess state
  const [reprocessLoading, setReprocessLoading] = useState(false);

  // Logs state
  const [logs, setLogs] = useState<LogsData | null>(null);

  const fetchSubmission = useCallback(async () => {
    const res = await fetch(`/api/submissions/${id}`);
    if (res.status === 404) {
      setNotFound(true);
      setLoading(false);
      return;
    }
    if (!res.ok) return;
    const data = await res.json();
    setSubmission(data);
    setLoading(false);
  }, [id]);

  // Poll while submission or any idea model is actively processing
  const isAnyAnalyzing = submission?.ideaModels?.some(
    (i) => i.analyzeStatus === 'queued' || i.analyzeStatus === 'processing',
  );
  const shouldPoll =
    submission?.status === 'queued' ||
    submission?.status === 'processing' ||
    isAnyAnalyzing;

  useEffect(() => {
    fetchSubmission();
    const interval = setInterval(() => {
      if (shouldPoll) fetchSubmission();
    }, 5000);
    return () => clearInterval(interval);
  }, [fetchSubmission, shouldPoll]);

  // Fetch logs — re-poll on same interval while processing/queued
  useEffect(() => {
    if (!submission) return;
    const fetchLogs = () => {
      fetch(`/api/submissions/${id}/logs`)
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => { if (data) setLogs(data); });
    };
    fetchLogs();
    const isActive = submission.status === 'queued' || submission.status === 'processing';
    if (!isActive) return;
    const interval = setInterval(fetchLogs, 5000);
    return () => clearInterval(interval);
  }, [id, submission?.id, submission?.status]); // eslint-disable-line react-hooks/exhaustive-deps

  async function handleReview(action: 'approve' | 'reject') {
    setReviewLoading(true);
    try {
      const res = await fetch(`/api/submissions/${id}/review`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, reason: action === 'reject' ? rejectReason : undefined }),
      });
      if (res.ok) {
        await fetchSubmission();
        setShowRejectReason(false);
        setRejectReason('');
      }
    } finally {
      setReviewLoading(false);
    }
  }

  async function handleReprocess() {
    setReprocessLoading(true);
    try {
      const res = await fetch(`/api/submissions/${id}/reprocess`, { method: 'POST' });
      if (res.ok) await fetchSubmission();
    } finally {
      setReprocessLoading(false);
    }
  }

  if (loading) {
    return <div className="text-sm text-muted-foreground py-8 text-center">Loading…</div>;
  }

  if (notFound || !submission) {
    return (
      <div className="text-center py-16">
        <p className="text-muted-foreground mb-4">Submission not found.</p>
        <Button asChild variant="outline" size="sm">
          <Link href="/dashboard">Back to Dashboard</Link>
        </Button>
      </div>
    );
  }

  const canReview = submission.status === 'pending_review';
  const canReprocess = submission.status === 'failed' || submission.status === 'processing';

  return (
    <div className="space-y-6 max-w-4xl">
      {/* Breadcrumb */}
      <div className="text-xs text-muted-foreground">
        <Link href="/dashboard" className="hover:underline">Dashboard</Link>
        {' / '}
        <span className="font-mono">{id.slice(0, 8)}…</span>
      </div>

      {/* Submission metadata */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0 flex-1">
              <CardTitle className="text-base font-mono truncate" title={submission.url}>
                <a href={submission.url} target="_blank" rel="noopener noreferrer" className="hover:underline text-blue-600">
                  {submission.url}
                </a>
              </CardTitle>
            </div>
            <span className={`flex-shrink-0 inline-flex items-center px-2.5 py-1 rounded text-xs font-medium ${STATUS_COLORS[submission.status]}`}>
              {submission.status.replace('_', ' ')}
            </span>
          </div>
        </CardHeader>
        <CardContent className="pt-0">
          <dl className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div>
              <dt className="text-muted-foreground">Source</dt>
              <dd className="font-medium capitalize mt-0.5">{submission.source}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Retry count</dt>
              <dd className="font-medium mt-0.5">{submission.retryCount}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Submitted</dt>
              <dd className="font-medium mt-0.5">{formatDate(submission.submittedAt)}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Completed</dt>
              <dd className="font-medium mt-0.5">{formatDate(submission.processingCompletedAt)}</dd>
            </div>
          </dl>

          {submission.statusReason && (
            <div className="mt-3 p-2 rounded bg-red-50 border border-red-100 text-xs text-red-700">
              Reason: {submission.statusReason}
            </div>
          )}

          {/* Processing elapsed time + staleness warning */}
          {submission.status === 'processing' && (() => {
            const elapsed = getElapsedMinutes(submission.processingStartedAt);
            if (elapsed == null) return null;
            const isStale = elapsed >= 5;
            return (
              <div className={`mt-3 p-2 rounded border text-xs ${isStale ? 'bg-yellow-50 border-yellow-200 text-yellow-800' : 'bg-blue-50 border-blue-100 text-blue-700'}`}>
                Processing for {elapsed < 1 ? 'less than a minute' : `${elapsed} minute${elapsed === 1 ? '' : 's'}`}.
                {isStale && (
                  <> This submission has been processing longer than expected. It may be stuck — n8n auto-recovery runs every 15 minutes, or you can reprocess manually.</>
                )}
              </div>
            );
          })()}

          {/* Action buttons */}
          <div className="mt-4 flex flex-wrap gap-2">
            {canReprocess && (
              <Button
                size="sm"
                variant="outline"
                onClick={handleReprocess}
                disabled={reprocessLoading}
              >
                {reprocessLoading ? 'Reprocessing…' : 'Reprocess'}
              </Button>
            )}

            {canReview && !showRejectReason && (
              <>
                <Button
                  size="sm"
                  onClick={() => handleReview('approve')}
                  disabled={reviewLoading}
                >
                  {reviewLoading ? 'Approving…' : 'Approve'}
                </Button>
                <Button
                  size="sm"
                  variant="destructive"
                  onClick={() => setShowRejectReason(true)}
                  disabled={reviewLoading}
                >
                  Reject
                </Button>
              </>
            )}

            {canReview && showRejectReason && (
              <div className="w-full space-y-2">
                <Label htmlFor="reject-reason" className="text-xs">Rejection reason (optional)</Label>
                <Textarea
                  id="reject-reason"
                  placeholder="Not relevant to business ideas…"
                  value={rejectReason}
                  onChange={(e) => setRejectReason(e.target.value)}
                  rows={2}
                  className="text-xs"
                />
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    variant="destructive"
                    onClick={() => handleReview('reject')}
                    disabled={reviewLoading}
                  >
                    {reviewLoading ? 'Rejecting…' : 'Confirm Reject'}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => { setShowRejectReason(false); setRejectReason(''); }}
                  >
                    Cancel
                  </Button>
                </div>
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Idea models */}
      {submission.ideaModels.length === 0 ? (
        <div className="text-sm text-muted-foreground text-center py-6 border rounded-md border-dashed">
          {submission.status === 'queued'
            ? 'Queued for processing…'
            : submission.status === 'processing'
            ? 'Extraction in progress… this page updates automatically.'
            : 'No ideas extracted yet.'}
        </div>
      ) : (
        <div>
          <div className="flex items-center gap-2 mb-3">
            <h2 className="text-sm font-semibold">
              {submission.ideaModels.length === 1
                ? '1 idea extracted'
                : `${submission.ideaModels.length} ideas extracted`}
            </h2>
            <span className="text-xs text-muted-foreground">from this source</span>
          </div>

          {submission.ideaModels.length === 1 ? (
            <Card>
              <CardContent className="pt-6">
                <IdeaModelCard idea={submission.ideaModels[0]} onAnalyze={fetchSubmission} />
              </CardContent>
            </Card>
          ) : (
            <Tabs defaultValue="0">
              <TabsList className="mb-4">
                {submission.ideaModels.map((idea, i) => (
                  <TabsTrigger key={idea.id} value={String(i)}>
                    Idea {idea.ideaNumber} of {idea.totalIdeasInSource}
                  </TabsTrigger>
                ))}
              </TabsList>
              {submission.ideaModels.map((idea, i) => (
                <TabsContent key={idea.id} value={String(i)}>
                  <Card>
                    <CardContent className="pt-6">
                      <IdeaModelCard idea={idea} onAnalyze={fetchSubmission} />
                    </CardContent>
                  </Card>
                </TabsContent>
              ))}
            </Tabs>
          )}
        </div>
      )}

      {/* Execution Log */}
      {logs && (
        <ExecutionLog
          logs={logs}
          defaultOpen={submission.status === 'failed' || submission.status === 'unprocessable'}
        />
      )}
    </div>
  );
}
