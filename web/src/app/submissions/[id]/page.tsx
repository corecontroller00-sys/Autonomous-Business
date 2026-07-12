'use client';

import { useEffect, useState, useCallback } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';

// ─── Types ────────────────────────────────────────────────────────────────────

type SubmissionStatus =
  | 'pending_validation' | 'queued' | 'processing' | 'ingested' | 'analyzed'
  | 'pending_review' | 'approved' | 'rejected' | 'unprocessable' | 'failed'
  | 'researched' | 'synthesized' | 'planning' | 'executing' | 'monitoring'
  | 'diagnosed' | 'succeeded' | 'abandoned';

interface ProcessStepData {
  id: string;
  stepNumber: number;
  title: string;
  instruction: string;
  tips: string[] | null;
  gotchas: string[] | null;
  expectedDuration: string | null;
  citationTimestampStart: string | null;
  citationTimestampEnd: string | null;
  citationQuote: string | null;
  confidence: string | null;
}

interface TechniqueData {
  id: string;
  name: string;
  description: string;
  implementation: string | null;
  whenToUse: string | null;
  whenNotToUse: string | null;
  citationTimestampStart: string | null;
  citationTimestampEnd: string | null;
  citationQuote: string | null;
}

interface DecisionFrameworkData {
  id: string;
  name: string;
  description: string;
  options: { option: string; pros: string[]; cons: string[]; when_best?: string }[];
  recommendation: string | null;
  citationQuote: string | null;
}

interface CommonMistakeData {
  id: string;
  mistake: string;
  consequence: string | null;
  fix: string | null;
  citationQuote: string | null;
}

interface ProcessToolData {
  id: string;
  toolName: string;
  purpose: string | null;
  isRequired: boolean;
  alternatives: string[] | null;
}

interface ProcessMetricData {
  id: string;
  metricName: string;
  value: string;
  citation: string | null;
  verified: boolean;
}

interface ProcessAssumptionData {
  id: string;
  statement: string;
  riskLevel: 'high' | 'medium' | 'low';
  yourContext: string | null;
}

interface ProcessData {
  id: string;
  processNumber: number;
  totalProcessesInSource: number;
  name: string;
  category: string;
  goal: string;
  depthScore: string;
  prerequisites: string[] | null;
  expectedOutcome: string | null;
  citationTimestampStart: string | null;
  citationTimestampEnd: string | null;
  analyzeStatus?: string;
  steps: ProcessStepData[];
  techniques: TechniqueData[];
  decisionFrameworks: DecisionFrameworkData[];
  commonMistakes: CommonMistakeData[];
  tools: ProcessToolData[];
  metrics: ProcessMetricData[];
  assumptions: ProcessAssumptionData[];
  gapReports?: GapReportData[];
  /** Original ANALYZE completeness score of the latest gap report (unchanged). */
  originalCompleteness?: number | null;
  /** Derived effective completeness after research closed gaps; null pre-research. */
  postResearchCompleteness?: number | null;
}

interface GapLibraryMatch {
  id: string;
  status: string; // suggested | accepted | rejected | applied
  similarity: string;
  fitScore: string | null;
  fitVerdict: string | null;
  fitAssessment: string | null;
  libraryProcessId: string;
  libraryProcessName: string;
  libraryProcessStatus: string;
  businessFunction: string;
  timesSucceeded: number;
}

interface GapData {
  id: string;
  stage: string;
  description: string;
  severity: number;
  researchability: string;
  status: string;
  gapType?: 'assumption' | 'open_question' | 'withheld';
  impact?: string | null;
  recommendation?: string | null;
  evidenceQuote?: string | null;
  matches?: GapLibraryMatch[];
}

interface GapReportData {
  id: string;
  completenessScore: string;
  iteration: number;
  analysisNotes: string | null;
  frameworkVariant: string;
  gaps: GapData[];
}

interface SourceMetadata {
  businessModelType: string | null;
  classificationConfidence: number | null;
  summary: string | null;
  categoryTags: string[] | null;
  timeSensitivity: string | null;
  marketWindowDeadline: string | null;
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
  sourceTitle: string | null;
  sourceChannelName: string | null;
  sourceVideoId: string | null;
  sourceMetadata: SourceMetadata | null;
  processes: ProcessData[];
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

// ─── Pipeline Phase Types ─────────────────────────────────────────────────────

interface ResearchSource {
  url: string;
  title: string | null;
  credibilityScore: number | null;
  sourceType: string | null;
}

interface ResearchConflict {
  claim: string;
  sources: string[];
  resolution: string | null;
}

interface DossierGapContext {
  gap_id: string;
  gap_description: string;
  gap_type: 'assumption' | 'open_question' | 'withheld';
  severity: number;
  gap_status: string;
  process_number: number | null;
  process_name: string | null;
}

interface ResearchDossier {
  id: string;
  gapId: string | null;
  gapTitle: string | null;
  summary: string | null;
  synthesisNotes: string | null;
  overallCoverage: 'full' | 'partial' | 'tangential' | 'none' | null;
  gap: DossierGapContext | null;
  sources: ResearchSource[];
  conflicts: ResearchConflict[];
  createdAt: string;
}

interface ResearchData {
  dossiers: ResearchDossier[];
}

interface PlaybookStep {
  stepNumber: number;
  title: string;
  description: string;
  automationTier: 'full_auto' | 'semi_auto' | 'manual';
  estimatedDuration: string | null;
  estimatedCostUsd: string | null;
  toolsRequired: string[] | null;
}

interface PlaybookMVT {
  coreAssumption: string;
  testType: string;
  successThreshold: string | null;
  failureThreshold: string | null;
}

interface Playbook {
  id: string;
  name: string;
  version: number;
  status: 'draft' | 'pending_approval' | 'approved' | 'rejected' | 'executing';
  budgetCapUsd: string | null;
  timeBudgetDays: number | null;
  mvt: PlaybookMVT | null;
  steps: PlaybookStep[];
  createdAt: string;
}

interface PlaybookData {
  playbooks: Playbook[];
}

interface DiagnosisHypothesis {
  hypothesis: string;
  confidence: number;
  evidence: string | null;
}

interface DiagnosisChangeRequest {
  id: string;
  changeType: string;
  description: string;
  status: string;
}

interface DiagnosisData {
  id: string;
  classification: 'working' | 'partial' | 'not_working' | 'insufficient_data';
  recommendation: 'tweak' | 'pivot' | 'research' | 'abandon';
  regressionDetected: boolean;
  summary: string | null;
  hypotheses: DiagnosisHypothesis[];
  changeRequests: DiagnosisChangeRequest[];
  createdAt: string;
}

interface TimelineEvent {
  id: string;
  phase: string;
  eventType: string;
  description: string;
  timestamp: string;
  metadata: Record<string, unknown> | null;
}

interface TimelineData {
  events: TimelineEvent[];
}

const PIPELINE_PHASES = [
  'INGEST', 'ANALYZE', 'RESEARCH', 'SYNTHESIZE', 'PLAN', 'EXECUTE', 'MONITOR', 'DIAGNOSE', 'DONE',
] as const;

/** Map submission status to the pipeline phase that is active or completed. */
function statusToPhaseIndex(status: SubmissionStatus): number {
  switch (status) {
    case 'pending_validation': case 'queued': case 'processing': return 0;
    case 'ingested': case 'pending_review': case 'approved': return 1;
    case 'analyzed': return 2;
    case 'researched': return 3;
    case 'synthesized': return 4;
    case 'planning': return 5;
    case 'executing': return 6;
    case 'monitoring': return 7;
    case 'diagnosed': return 8;
    case 'succeeded': return 8;
    case 'rejected': case 'unprocessable': case 'failed': case 'abandoned': return -1;
    default: return 0;
  }
}

const CLASSIFICATION_COLORS: Record<string, string> = {
  working: 'bg-green-100 text-green-700',
  partial: 'bg-yellow-100 text-yellow-700',
  not_working: 'bg-red-100 text-red-700',
  insufficient_data: 'bg-gray-100 text-gray-600',
};

const RECOMMENDATION_COLORS: Record<string, string> = {
  tweak: 'bg-blue-100 text-blue-700',
  pivot: 'bg-orange-100 text-orange-700',
  research: 'bg-purple-100 text-purple-700',
  abandon: 'bg-red-200 text-red-800',
};

const AUTOMATION_TIER_COLORS: Record<string, string> = {
  full_auto: 'bg-green-100 text-green-700',
  semi_auto: 'bg-yellow-100 text-yellow-700',
  manual: 'bg-gray-100 text-gray-600',
};

// ─── Helpers ──────────────────────────────────────────────────────────────────

const STATUS_COLORS: Record<SubmissionStatus, string> = {
  pending_validation: 'bg-gray-100 text-gray-700',
  queued: 'bg-blue-100 text-blue-700',
  processing: 'bg-yellow-100 text-yellow-700',
  ingested: 'bg-green-100 text-green-700',
  analyzed: 'bg-teal-100 text-teal-700',
  pending_review: 'bg-purple-100 text-purple-700',
  approved: 'bg-green-200 text-green-800',
  rejected: 'bg-red-100 text-red-700',
  unprocessable: 'bg-orange-100 text-orange-700',
  failed: 'bg-red-200 text-red-800',
  researched: 'bg-teal-100 text-teal-700',
  synthesized: 'bg-cyan-100 text-cyan-700',
  planning: 'bg-sky-100 text-sky-700',
  executing: 'bg-indigo-100 text-indigo-700',
  monitoring: 'bg-violet-100 text-violet-700',
  diagnosed: 'bg-fuchsia-100 text-fuchsia-700',
  succeeded: 'bg-emerald-200 text-emerald-800',
  abandoned: 'bg-gray-200 text-gray-700',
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

function depthColor(score: number): string {
  if (score >= 0.8) return 'bg-emerald-500';
  if (score >= 0.5) return 'bg-amber-500';
  if (score >= 0.2) return 'bg-orange-500';
  return 'bg-red-500';
}

function depthLabel(score: number): string {
  if (score >= 0.8) return 'Comprehensive';
  if (score >= 0.5) return 'Substantial';
  if (score >= 0.2) return 'Overview';
  return 'Mentioned';
}

// ─── Source Metadata Section ──────────────────────────────────────────────────

function SourceMetadataSection({ meta }: { meta: SourceMetadata }) {
  return (
    <Card>
      <CardHeader className="py-3 px-4">
        <CardTitle className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Source Classification</CardTitle>
      </CardHeader>
      <CardContent className="px-4 pb-4 pt-0 space-y-3">
        <div className="flex flex-wrap gap-2">
          {meta.businessModelType && (
            <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-slate-100 text-slate-700 capitalize">
              {meta.businessModelType.replace('_', ' ')}
            </span>
          )}
          {meta.classificationConfidence != null && (
            <span className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-medium ${meta.classificationConfidence >= 0.7 ? 'bg-green-100 text-green-700' : meta.classificationConfidence >= 0.4 ? 'bg-yellow-100 text-yellow-700' : 'bg-red-100 text-red-700'}`}>
              {Math.round(meta.classificationConfidence * 100)}% confidence
            </span>
          )}
          {meta.timeSensitivity && (
            <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-blue-50 text-blue-600 capitalize">
              {meta.timeSensitivity.replace('_', ' ')}
            </span>
          )}
        </div>
        {meta.summary && (
          <p className="text-sm leading-relaxed text-foreground">{meta.summary}</p>
        )}
        {meta.categoryTags && meta.categoryTags.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {meta.categoryTags.map((tag) => (
              <Badge key={tag} variant="secondary" className="text-xs">{tag}</Badge>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

// ─── Process Card ─────────────────────────────────────────────────────────────

function AnalyzeStatusBadge({ analyzeStatus }: { analyzeStatus?: string }) {
  const status = analyzeStatus ?? 'pending';
  if (status === 'completed') {
    return (
      <Badge variant="outline" className="text-xs border-green-300 text-green-700 bg-green-50">
        Analysis complete
      </Badge>
    );
  }
  if (status === 'queued' || status === 'processing') {
    return (
      <Badge variant="outline" className="text-xs border-yellow-300 text-yellow-700 bg-yellow-50 animate-pulse">
        {status === 'queued' ? 'Queued for analysis…' : 'Analyzing…'}
      </Badge>
    );
  }
  if (status === 'failed') {
    return (
      <Badge variant="outline" className="text-xs border-red-300 text-red-700 bg-red-50">
        Analysis failed
      </Badge>
    );
  }
  return null;
}

function severityBadge(severity: number) {
  const colors: Record<number, string> = {
    5: 'bg-red-100 text-red-800 border-red-200',
    4: 'bg-orange-100 text-orange-800 border-orange-200',
    3: 'bg-yellow-100 text-yellow-800 border-yellow-200',
    2: 'bg-blue-100 text-blue-800 border-blue-200',
    1: 'bg-gray-100 text-gray-600 border-gray-200',
  };
  const labels: Record<number, string> = {
    5: 'Blocking', 4: 'Critical', 3: 'Degrading', 2: 'Suboptimal', 1: 'Cosmetic',
  };
  return (
    <span className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium border ${colors[severity] || colors[3]}`}>
      {labels[severity] || `Sev ${severity}`}
    </span>
  );
}

function gapTypeBadge(gapType?: GapData['gapType']) {
  if (!gapType) return null;
  const variant =
    gapType === 'withheld' ? 'destructive' : gapType === 'assumption' ? 'secondary' : 'outline';
  return (
    <Badge variant={variant} className="text-[10px] flex-shrink-0 capitalize">
      {gapType.replace('_', ' ')}
    </Badge>
  );
}

function coverageBadge(coverage: ResearchDossier['overallCoverage']) {
  if (!coverage) return null;
  const colors: Record<string, string> = {
    full: 'border-emerald-300 text-emerald-700 bg-emerald-50',
    partial: 'border-yellow-300 text-yellow-700 bg-yellow-50',
    tangential: 'border-orange-300 text-orange-700 bg-orange-50',
    none: 'border-red-300 text-red-700 bg-red-50',
  };
  return (
    <Badge variant="outline" className={`text-[10px] flex-shrink-0 capitalize ${colors[coverage] ?? ''}`}>
      {coverage} coverage
    </Badge>
  );
}

function truncateText(text: string, max: number): string {
  if (text.length <= max) return text;
  return `${text.slice(0, max).trimEnd()}…`;
}

function fitVerdictBadge(verdict: string) {
  const colors: Record<string, string> = {
    strong: 'border-green-300 text-green-700 bg-green-50',
    partial: 'border-amber-300 text-amber-700 bg-amber-50',
    poor: 'border-red-300 text-red-700 bg-red-50',
  };
  return (
    <Badge
      variant="outline"
      className={`text-[10px] flex-shrink-0 ${colors[verdict] ?? ''}`}
    >
      {verdict} fit
    </Badge>
  );
}

function GapLibrarySuggestions({ gap, onChanged }: { gap: GapData; onChanged?: () => void }) {
  const [pendingId, setPendingId] = useState<string | null>(null);

  const visible = (gap.matches ?? []).filter((m) => m.status !== 'rejected');
  if (visible.length === 0) return null;

  async function decide(matchId: string, action: 'accept' | 'reject') {
    setPendingId(matchId);
    try {
      const res = await fetch(`/api/gaps/${gap.id}/matches/${matchId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action }),
      });
      if (res.ok) onChanged?.();
    } finally {
      setPendingId(null);
    }
  }

  return (
    <div className="rounded border bg-muted/40 p-2 space-y-1.5">
      <div className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
        Library suggestions
      </div>
      {visible.map((m) => (
        <div key={m.id} className="flex items-start gap-2">
          <div className="flex-1 min-w-0">
            <Link
              href={`/library/${m.libraryProcessId}`}
              className="font-medium text-blue-600 hover:underline"
            >
              {m.libraryProcessName}
            </Link>
            <span className="text-muted-foreground">
              {' '}· {Math.round(parseFloat(m.similarity) * 100)}% match
            </span>{' '}
            {m.fitVerdict && fitVerdictBadge(m.fitVerdict)}
            {m.fitAssessment && (
              <p className="text-muted-foreground mt-0.5">{m.fitAssessment}</p>
            )}
          </div>
          {m.status === 'suggested' ? (
            <div className="flex gap-1 flex-shrink-0">
              <Button
                size="sm"
                variant="outline"
                className="h-6 px-2 text-[10px]"
                disabled={pendingId === m.id}
                onClick={() => decide(m.id, 'accept')}
              >
                Accept
              </Button>
              <Button
                size="sm"
                variant="ghost"
                className="h-6 px-2 text-[10px]"
                disabled={pendingId === m.id}
                onClick={() => decide(m.id, 'reject')}
              >
                Reject
              </Button>
            </div>
          ) : (
            <Badge variant="outline" className="text-[10px] flex-shrink-0">
              {m.status}
            </Badge>
          )}
        </div>
      ))}
    </div>
  );
}

function GapReportSection({
  reports,
  submissionId,
  onRefresh,
  postResearchCompleteness,
}: {
  reports: GapReportData[];
  submissionId?: string;
  onRefresh?: () => void;
  postResearchCompleteness?: number | null;
}) {
  const [researchLoading, setResearchLoading] = useState(false);
  const latest = reports[reports.length - 1];
  const score = parseFloat(latest.completenessScore);
  const scorePercent = Math.round(score * 100);
  const postScore = postResearchCompleteness ?? null;
  const postPercent = postScore != null ? Math.round(postScore * 100) : null;
  const sorted = [...latest.gaps].sort((a, b) => b.severity - a.severity);

  // "Research anyway" applies when every open gap is waiting on a library
  // suggestion decision (research was gated by the library).
  const openGaps = latest.gaps.filter((g) => g.status === 'open');
  const allOpenMatched =
    openGaps.length > 0 &&
    openGaps.every((g) => (g.matches ?? []).some((m) => m.status === 'suggested'));

  async function handleResearchAnyway() {
    if (!submissionId) return;
    setResearchLoading(true);
    try {
      const res = await fetch(`/api/submissions/${submissionId}/research`, {
        method: 'POST',
      });
      if (res.ok) onRefresh?.();
    } finally {
      setResearchLoading(false);
    }
  }

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-y-1.5 mb-3">
        <h4 className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
          Gap Analysis
        </h4>
        <div className="flex items-center gap-2">
          {allOpenMatched && submissionId && (
            <Button
              size="sm"
              variant="ghost"
              className="h-6 px-2 text-[10px]"
              disabled={researchLoading}
              onClick={handleResearchAnyway}
            >
              Research anyway
            </Button>
          )}
          <span className="text-xs text-muted-foreground">Completeness</span>
          <div className="w-20 h-2 bg-muted rounded-full overflow-hidden">
            <div
              className={`h-full rounded-full ${score >= 0.7 ? 'bg-green-500' : score >= 0.4 ? 'bg-yellow-500' : 'bg-red-500'}`}
              style={{ width: `${scorePercent}%` }}
            />
          </div>
          <span className="text-xs font-semibold">
            {scorePercent}%
            {postPercent != null && (
              <span className="font-normal text-muted-foreground"> initial</span>
            )}
          </span>
          {postPercent != null && (
            <>
              <span className="text-xs text-muted-foreground" aria-hidden>→</span>
              <div className="w-20 h-2 bg-muted rounded-full overflow-hidden">
                <div
                  className="h-full rounded-full bg-emerald-500"
                  style={{ width: `${postPercent}%` }}
                />
              </div>
              <span className="text-xs font-semibold text-emerald-700">
                {postPercent}%
                <span className="font-normal text-muted-foreground"> with research</span>
              </span>
            </>
          )}
        </div>
      </div>
      {latest.analysisNotes && (
        <p className="text-xs text-muted-foreground mb-3 italic">{latest.analysisNotes}</p>
      )}
      <div className="space-y-2">
        {sorted.map((gap) => (
          <div key={gap.id} className="text-xs rounded border p-2 bg-card space-y-1.5">
            <div className="flex flex-wrap items-start gap-2">
              {severityBadge(gap.severity)}
              {gapTypeBadge(gap.gapType)}
              <div className="flex-1 min-w-[12rem]">
                <span className="font-medium text-muted-foreground">[{gap.stage}]</span>{' '}
                <span>{gap.description}</span>
              </div>
              {gap.status === 'resolved_by_library' && (
                <Badge
                  variant="outline"
                  className="text-[10px] flex-shrink-0 border-emerald-300 text-emerald-700 bg-emerald-50"
                >
                  resolved by library
                </Badge>
              )}
              <Badge variant="outline" className="text-[10px] flex-shrink-0">
                {gap.researchability}
              </Badge>
            </div>
            {(gap.impact || gap.recommendation) && (
              <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[10px] text-muted-foreground">
                {gap.impact && <span>Impact: {gap.impact}</span>}
                {gap.recommendation && (
                  <span>Recommendation: {gap.recommendation.replace(/_/g, ' ')}</span>
                )}
              </div>
            )}
            {gap.evidenceQuote && (
              <blockquote className="pl-2 border-l-2 border-muted italic text-muted-foreground">
                &ldquo;{gap.evidenceQuote}&rdquo;
              </blockquote>
            )}
            <GapLibrarySuggestions gap={gap} onChanged={onRefresh} />
          </div>
        ))}
      </div>
      <div className="mt-2 text-[10px] text-muted-foreground">
        {latest.gaps.length} gaps identified · Iteration {latest.iteration}
      </div>
    </div>
  );
}

function ProcessCard({
  process,
  submissionId,
  onRefresh,
}: {
  process: ProcessData;
  submissionId?: string;
  onRefresh?: () => void;
}) {
  const depth = parseFloat(process.depthScore);
  const depthPercent = Math.round(depth * 100);

  return (
    <div className="space-y-6">
      {/* Header: name, category, depth, goal */}
      <div>
        <div className="flex flex-wrap items-center gap-2 mb-2">
          <h3 className="text-base font-semibold">{process.name}</h3>
          <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-slate-100 text-slate-700 capitalize">
            {process.category.replace('_', ' ')}
          </span>
        </div>

        {/* Depth score bar */}
        <div className="flex items-center gap-2 mb-3">
          <span className="text-xs text-muted-foreground w-12 flex-shrink-0">Depth</span>
          <div className="w-32 h-2.5 bg-muted rounded-full overflow-hidden">
            <div className={`h-full rounded-full ${depthColor(depth)}`} style={{ width: `${depthPercent}%` }} />
          </div>
          <span className="text-xs font-medium">{depthPercent}%</span>
          <span className="text-[10px] text-muted-foreground">({depthLabel(depth)})</span>
        </div>

        <p className="text-sm text-foreground leading-relaxed">{process.goal}</p>

        {process.prerequisites && (process.prerequisites as string[]).length > 0 && (
          <div className="mt-2">
            <span className="text-xs text-muted-foreground font-medium">Prerequisites: </span>
            <span className="text-xs text-foreground">{(process.prerequisites as string[]).join(', ')}</span>
          </div>
        )}
        {process.expectedOutcome && (
          <div className="mt-1">
            <span className="text-xs text-muted-foreground font-medium">Expected outcome: </span>
            <span className="text-xs text-foreground">{process.expectedOutcome}</span>
          </div>
        )}

        {/* Analyze status */}
        <div className="mt-3">
          <AnalyzeStatusBadge analyzeStatus={process.analyzeStatus} />
        </div>
      </div>

      {/* Gap Analysis Results */}
      {process.gapReports && process.gapReports.length > 0 && (
        <GapReportSection
          reports={process.gapReports}
          submissionId={submissionId}
          onRefresh={onRefresh}
          postResearchCompleteness={process.postResearchCompleteness}
        />
      )}

      {/* Steps */}
      {process.steps.length > 0 && (
        <div>
          <h4 className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-2">Steps</h4>
          <ol className="space-y-4">
            {process.steps.map((step) => (
              <li key={step.id} className="flex gap-3">
                <span className="flex-shrink-0 w-6 h-6 rounded-full bg-muted flex items-center justify-center text-xs font-semibold">
                  {step.stepNumber}
                </span>
                <div className="flex-1 min-w-0 space-y-1.5">
                  <p className="text-sm font-medium">{step.title}</p>
                  <p className="text-sm text-foreground leading-relaxed">{step.instruction}</p>

                  {/* Tips */}
                  {step.tips && step.tips.length > 0 && (
                    <div className="space-y-0.5">
                      {step.tips.map((tip, i) => (
                        <div key={i} className="flex items-start gap-1.5 text-xs text-green-700 bg-green-50 rounded px-2 py-1">
                          <span className="flex-shrink-0 font-medium">Tip:</span>
                          <span>{tip}</span>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Gotchas */}
                  {step.gotchas && step.gotchas.length > 0 && (
                    <div className="space-y-0.5">
                      {step.gotchas.map((gotcha, i) => (
                        <div key={i} className="flex items-start gap-1.5 text-xs text-amber-700 bg-amber-50 rounded px-2 py-1">
                          <span className="flex-shrink-0 font-medium">Watch out:</span>
                          <span>{gotcha}</span>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="flex flex-wrap gap-2">
                    {step.expectedDuration && (
                      <span className="text-xs text-muted-foreground bg-muted px-1.5 py-0.5 rounded">{step.expectedDuration}</span>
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
                    <blockquote className="pl-2 border-l-2 border-muted text-xs text-muted-foreground italic">
                      &ldquo;{step.citationQuote}&rdquo;
                    </blockquote>
                  )}
                </div>
              </li>
            ))}
          </ol>
        </div>
      )}

      {/* Techniques */}
      {process.techniques.length > 0 && (
        <details>
          <summary className="cursor-pointer text-xs font-semibold text-muted-foreground uppercase tracking-wide py-1 select-none hover:text-foreground">
            Techniques ({process.techniques.length})
          </summary>
          <div className="mt-2 space-y-3">
            {process.techniques.map((t) => (
              <div key={t.id} className="rounded-md border p-3 space-y-1">
                <p className="text-sm font-medium">{t.name}</p>
                <p className="text-xs text-foreground">{t.description}</p>
                {t.implementation && (
                  <p className="text-xs text-muted-foreground"><span className="font-medium">How: </span>{t.implementation}</p>
                )}
                {t.whenToUse && (
                  <p className="text-xs text-green-700"><span className="font-medium">When to use: </span>{t.whenToUse}</p>
                )}
                {t.whenNotToUse && (
                  <p className="text-xs text-amber-700"><span className="font-medium">When NOT to use: </span>{t.whenNotToUse}</p>
                )}
                {t.citationQuote && (
                  <blockquote className="pl-2 border-l-2 border-muted text-xs text-muted-foreground italic">
                    &ldquo;{t.citationQuote}&rdquo;
                  </blockquote>
                )}
              </div>
            ))}
          </div>
        </details>
      )}

      {/* Decision Frameworks */}
      {process.decisionFrameworks.length > 0 && (
        <details>
          <summary className="cursor-pointer text-xs font-semibold text-muted-foreground uppercase tracking-wide py-1 select-none hover:text-foreground">
            Decision Frameworks ({process.decisionFrameworks.length})
          </summary>
          <div className="mt-2 space-y-3">
            {process.decisionFrameworks.map((df) => (
              <div key={df.id} className="rounded-md border p-3 space-y-2">
                <p className="text-sm font-medium">{df.name}</p>
                <p className="text-xs text-foreground">{df.description}</p>
                {df.options.length > 0 && (
                  <div className="rounded border overflow-x-auto">
                    <table className="w-full min-w-[480px] text-xs">
                      <thead className="bg-muted/50">
                        <tr>
                          <th className="text-left px-2 py-1 font-medium">Option</th>
                          <th className="text-left px-2 py-1 font-medium">Pros</th>
                          <th className="text-left px-2 py-1 font-medium">Cons</th>
                          <th className="text-left px-2 py-1 font-medium">Best when</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y">
                        {df.options.map((opt, i) => (
                          <tr key={i}>
                            <td className="px-2 py-1 font-medium">{opt.option}</td>
                            <td className="px-2 py-1 text-green-700">{opt.pros?.join(', ') || '—'}</td>
                            <td className="px-2 py-1 text-red-700">{opt.cons?.join(', ') || '—'}</td>
                            <td className="px-2 py-1 text-muted-foreground">{opt.when_best || '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
                {df.recommendation && (
                  <p className="text-xs text-foreground"><span className="font-medium">Recommendation: </span>{df.recommendation}</p>
                )}
                {df.citationQuote && (
                  <blockquote className="pl-2 border-l-2 border-muted text-xs text-muted-foreground italic">
                    &ldquo;{df.citationQuote}&rdquo;
                  </blockquote>
                )}
              </div>
            ))}
          </div>
        </details>
      )}

      {/* Common Mistakes */}
      {process.commonMistakes.length > 0 && (
        <details>
          <summary className="cursor-pointer text-xs font-semibold text-muted-foreground uppercase tracking-wide py-1 select-none hover:text-foreground">
            Common Mistakes ({process.commonMistakes.length})
          </summary>
          <div className="mt-2 space-y-2">
            {process.commonMistakes.map((cm) => (
              <div key={cm.id} className="rounded-md border border-red-100 bg-red-50/50 p-3 space-y-1">
                <p className="text-sm font-medium text-red-800">{cm.mistake}</p>
                {cm.consequence && (
                  <p className="text-xs text-red-700"><span className="font-medium">Consequence: </span>{cm.consequence}</p>
                )}
                {cm.fix && (
                  <p className="text-xs text-green-700"><span className="font-medium">Fix: </span>{cm.fix}</p>
                )}
                {cm.citationQuote && (
                  <blockquote className="pl-2 border-l-2 border-red-200 text-xs text-muted-foreground italic">
                    &ldquo;{cm.citationQuote}&rdquo;
                  </blockquote>
                )}
              </div>
            ))}
          </div>
        </details>
      )}

      {/* Tools */}
      {process.tools.length > 0 && (
        <div>
          <h4 className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-2">Tools</h4>
          <div className="flex flex-wrap gap-2">
            {process.tools.map((t) => (
              <div key={t.id} className="group relative">
                <Badge variant={t.isRequired ? 'default' : 'outline'} className="text-xs">
                  {t.toolName}
                  {t.isRequired && <span className="ml-1 text-[10px] opacity-70">req</span>}
                </Badge>
                {(t.purpose || (t.alternatives && t.alternatives.length > 0)) && (
                  <div className="absolute z-10 hidden group-hover:block bottom-full left-0 mb-1 p-2 rounded border bg-popover shadow-md text-xs min-w-[180px]">
                    {t.purpose && <p>{t.purpose}</p>}
                    {t.alternatives && t.alternatives.length > 0 && (
                      <p className="text-muted-foreground mt-1">Alt: {(t.alternatives as string[]).join(', ')}</p>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Metrics */}
      {process.metrics.length > 0 && (
        <div>
          <h4 className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-2">Claimed Metrics</h4>
          <div className="rounded-md border overflow-x-auto">
            <table className="w-full min-w-[360px] text-sm">
              <thead className="bg-muted/50">
                <tr>
                  <th className="text-left px-3 py-2 text-xs font-medium">Metric</th>
                  <th className="text-left px-3 py-2 text-xs font-medium">Value</th>
                  <th className="text-left px-3 py-2 text-xs font-medium">Citation</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {process.metrics.map((m) => (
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

      {/* Assumptions */}
      {process.assumptions.length > 0 && (
        <div>
          <h4 className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-2">Assumptions</h4>
          <div className="space-y-2">
            {process.assumptions.map((a) => (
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
    </div>
  );
}

// ─── Pipeline Stepper ─────────────────────────────────────────────────────────

function PipelineStepper({ status }: { status: SubmissionStatus }) {
  const currentIndex = statusToPhaseIndex(status);
  const isFailed = currentIndex === -1;

  return (
    <div className="w-full overflow-x-auto">
      <div className="flex items-center min-w-[600px] gap-0">
        {PIPELINE_PHASES.map((phase, i) => {
          const isCompleted = !isFailed && currentIndex > i;
          const isCurrent = !isFailed && currentIndex === i;
          const isFuture = isFailed || currentIndex < i;

          return (
            <div key={phase} className="flex items-center flex-1">
              <div className="flex flex-col items-center flex-1">
                <div
                  className={`w-7 h-7 rounded-full flex items-center justify-center text-[10px] font-bold border-2 transition-colors ${
                    isCompleted
                      ? 'bg-green-500 border-green-500 text-white'
                      : isCurrent
                      ? 'bg-blue-500 border-blue-500 text-white'
                      : isFailed && status !== 'abandoned' && i === 0
                      ? 'bg-red-500 border-red-500 text-white'
                      : 'bg-muted border-muted-foreground/20 text-muted-foreground'
                  }`}
                >
                  {isCompleted ? '\u2713' : i + 1}
                </div>
                <span
                  className={`mt-1 text-[10px] font-medium leading-tight text-center ${
                    isCompleted
                      ? 'text-green-700'
                      : isCurrent
                      ? 'text-blue-700 font-semibold'
                      : 'text-muted-foreground'
                  }`}
                >
                  {phase}
                </span>
              </div>
              {i < PIPELINE_PHASES.length - 1 && (
                <div
                  className={`h-0.5 flex-1 min-w-[12px] -mt-4 ${
                    isCompleted ? 'bg-green-400' : 'bg-muted-foreground/15'
                  }`}
                />
              )}
            </div>
          );
        })}
      </div>
      {isFailed && (
        <p className="text-xs text-red-600 mt-2 text-center">
          Pipeline stopped: {status.replace('_', ' ')}
        </p>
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
        {workflowRuns.length > 0 && (
          <Card>
            <CardHeader className="py-3 px-4">
              <CardTitle className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Workflow Runs</CardTitle>
            </CardHeader>
            <CardContent className="px-4 pb-3 pt-0">
              <div className="rounded-md border overflow-x-auto">
                <table className="w-full min-w-[480px] text-xs">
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

        {apiCalls.length > 0 && (
          <Card>
            <CardHeader className="py-3 px-4">
              <CardTitle className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">API Costs</CardTitle>
            </CardHeader>
            <CardContent className="px-4 pb-3 pt-0">
              <div className="rounded-md border overflow-x-auto">
                <table className="w-full min-w-[520px] text-xs">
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

  // Analyze all state
  const [analyzeAllLoading, setAnalyzeAllLoading] = useState(false);

  // Pipeline phase data
  const [researchData, setResearchData] = useState<ResearchData | null>(null);
  const [playbookData, setPlaybookData] = useState<PlaybookData | null>(null);
  const [diagnosisData, setDiagnosisData] = useState<DiagnosisData | null>(null);
  const [timelineData, setTimelineData] = useState<TimelineData | null>(null);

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

  // Poll while submission is in any non-terminal state
  const TERMINAL_STATUSES = new Set(['rejected', 'unprocessable', 'failed', 'succeeded', 'abandoned']);
  const shouldPoll = !!submission && !TERMINAL_STATUSES.has(submission.status);

  useEffect(() => {
    fetchSubmission();
    const interval = setInterval(() => {
      if (shouldPoll) fetchSubmission();
    }, 5000);
    return () => clearInterval(interval);
  }, [fetchSubmission, shouldPoll]);

  // Fetch logs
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

  // Status helpers for conditional rendering
  const STATUS_ORDER: SubmissionStatus[] = [
    'pending_validation', 'queued', 'processing', 'ingested', 'pending_review', 'approved',
    'analyzed', 'researched', 'synthesized', 'planning', 'executing', 'monitoring', 'diagnosed', 'succeeded',
  ];

  const statusAtLeast = (target: SubmissionStatus): boolean => {
    if (!submission) return false;
    const currentIdx = STATUS_ORDER.indexOf(submission.status);
    const targetIdx = STATUS_ORDER.indexOf(target);
    if (currentIdx === -1 || targetIdx === -1) return false;
    return currentIdx >= targetIdx;
  };

  const showResearch = statusAtLeast('researched');
  const showPlaybook = statusAtLeast('synthesized');
  const showExecution = statusAtLeast('executing');
  const showMonitoring = statusAtLeast('monitoring');
  const showDiagnosis = statusAtLeast('diagnosed');

  // Fetch research dossiers
  useEffect(() => {
    if (!submission || !showResearch) return;
    fetch(`/api/submissions/${id}/research`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data) setResearchData({ dossiers: data.data ?? data.dossiers ?? [] });
      })
      .catch(() => {});
  }, [id, submission?.status, showResearch]); // eslint-disable-line react-hooks/exhaustive-deps

  // Fetch playbooks (served by GET /api/submissions/[id]/synthesize)
  useEffect(() => {
    if (!submission || !showPlaybook) return;
    fetch(`/api/submissions/${id}/synthesize`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!data) return;
        const rawPlaybooks = data.data ?? data.playbooks ?? [];
        // Transform snake_case DB fields to camelCase for the page
        const playbooks = rawPlaybooks.map((pb: Record<string, unknown>) => {
          const mvtRaw = pb.mvt as Record<string, unknown> | null;
          const stepsRaw = (pb.steps ?? []) as Record<string, unknown>[];
          return {
            id: pb.id,
            name: pb.name ?? pb.variantLabel ?? `Playbook v${pb.version ?? 1}`,
            version: pb.version ?? 1,
            status: pb.status ?? 'draft',
            budgetCapUsd: pb.budgetCapUsd ?? pb.budget_cap_usd ?? null,
            timeBudgetDays: pb.timeBudgetDays ?? pb.time_budget_days ?? null,
            mvt: mvtRaw ? {
              coreAssumption: mvtRaw.coreAssumption ?? mvtRaw.core_assumption ?? '',
              testType: mvtRaw.testType ?? mvtRaw.test_type ?? '',
              successThreshold: mvtRaw.successThreshold ?? mvtRaw.success_threshold ?? null,
              failureThreshold: mvtRaw.failureThreshold ?? mvtRaw.failure_threshold ?? null,
            } : null,
            steps: stepsRaw.map((s: Record<string, unknown>) => ({
              stepNumber: s.stepNumber ?? s.step_number ?? 0,
              title: s.title ?? s.action ?? '',
              description: s.description ?? s.successCriteria ?? s.success_criteria ?? '',
              automationTier: s.automationTier ?? s.automation_tier ?? 'manual',
              estimatedDuration: s.estimatedDuration ?? s.estimated_hours
                ? `${s.estimatedDuration ?? s.estimated_hours ?? s.estimatedHours}h`
                : null,
              estimatedCostUsd: s.estimatedCostUsd ?? s.estimated_cost_usd ?? null,
              toolsRequired: s.toolsRequired ?? s.tools_required ?? null,
            })),
            createdAt: pb.createdAt ?? pb.created_at ?? new Date().toISOString(),
          };
        });
        setPlaybookData({ playbooks });
      })
      .catch(() => {});
  }, [id, submission?.status, showPlaybook]); // eslint-disable-line react-hooks/exhaustive-deps

  // Fetch diagnosis
  useEffect(() => {
    if (!submission || !showDiagnosis) return;
    fetch(`/api/submissions/${id}/diagnosis`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!data) return;
        // API returns an array of reports — take the latest one
        const reports = Array.isArray(data) ? data : [data];
        if (reports.length === 0) return;
        const latest = reports[reports.length - 1];
        setDiagnosisData({
          id: latest.id,
          classification: latest.classification ?? 'insufficient_data',
          recommendation: latest.recommendation ?? 'research',
          regressionDetected: latest.regressionDetected ?? false,
          summary: latest.summary ?? null,
          hypotheses: (latest.hypotheses ?? []).map((h: Record<string, unknown>) => ({
            hypothesis: h.hypothesis ?? h.description ?? '',
            confidence: typeof h.confidence === 'number' ? h.confidence : 0,
            evidence: (h.evidence as string) ?? null,
          })),
          changeRequests: (latest.changeRequests ?? []).map((cr: Record<string, unknown>) => ({
            id: cr.id as string,
            changeType: (cr.changeType as string) ?? 'unknown',
            description: (cr.description as string) ?? '',
            status: (cr.status as string) ?? 'pending',
          })),
          createdAt: latest.createdAt ?? new Date().toISOString(),
        });
      })
      .catch(() => {});
  }, [id, submission?.status, showDiagnosis]); // eslint-disable-line react-hooks/exhaustive-deps

  // Fetch timeline
  useEffect(() => {
    if (!submission) return;
    fetch(`/api/submissions/${id}/timeline`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!data?.events) return;
        setTimelineData({
          events: data.events.map((evt: Record<string, unknown>, i: number) => ({
            id: (evt.id as string) ?? `evt-${i}`,
            phase: (evt.state as string) ?? (evt.gateType as string) ?? (evt.type as string) ?? '',
            eventType: (evt.trigger as string) ?? (evt.status as string) ?? (evt.type as string) ?? '',
            description: (evt.description as string) ?? '',
            timestamp: evt.timestamp as string,
            metadata: (evt.metadata as Record<string, unknown>) ?? null,
          })),
        });
      })
      .catch(() => {});
  }, [id, submission?.status]); // eslint-disable-line react-hooks/exhaustive-deps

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

  async function handleAnalyzeAll() {
    if (!submission) return;
    setAnalyzeAllLoading(true);
    try {
      await Promise.all(
        submission.processes
          .filter((p) => p.analyzeStatus !== 'completed' && p.analyzeStatus !== 'queued' && p.analyzeStatus !== 'processing')
          .map((p) => fetch(`/api/processes/${p.id}/analyze`, { method: 'POST' })),
      );
      await fetchSubmission();
    } finally {
      setAnalyzeAllLoading(false);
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
  const canReprocess = submission.status === 'failed' || submission.status === 'processing' || submission.status === 'queued';

  return (
    <div className="space-y-6 max-w-4xl">
      {/* Breadcrumb */}
      <div className="text-xs text-muted-foreground">
        <Link href="/dashboard" className="hover:underline">Dashboard</Link>
        {' / '}
        <span className="font-mono">{id.slice(0, 8)}…</span>
      </div>

      {/* Pipeline Status Stepper */}
      <Card>
        <CardContent className="py-4 px-4">
          <PipelineStepper status={submission.status} />
        </CardContent>
      </Card>

      {/* Submission header */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0 flex-1">
              <CardTitle className="text-lg leading-snug">
                <a href={submission.url} target="_blank" rel="noopener noreferrer" className="hover:underline text-blue-600">
                  {submission.sourceTitle || submission.url}
                </a>
              </CardTitle>
              {submission.sourceChannelName && (
                <p className="mt-1 text-xs text-muted-foreground font-medium">{submission.sourceChannelName}</p>
              )}
            </div>
            <span className={`flex-shrink-0 inline-flex items-center px-2.5 py-1 rounded text-xs font-medium ${STATUS_COLORS[submission.status]}`}>
              {submission.status.replace('_', ' ')}
            </span>
          </div>
        </CardHeader>
        <CardContent className="pt-0 space-y-3">
          {/* Source classification inline */}
          {submission.sourceMetadata && submission.sourceMetadata.businessModelType && (
            <>
              <div className="flex flex-wrap gap-2">
                {submission.sourceMetadata.businessModelType && (
                  <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-slate-100 text-slate-700 capitalize">
                    {submission.sourceMetadata.businessModelType.replace('_', ' ')}
                  </span>
                )}
                {submission.sourceMetadata.classificationConfidence != null && (
                  <span className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-medium ${submission.sourceMetadata.classificationConfidence >= 0.7 ? 'bg-green-100 text-green-700' : submission.sourceMetadata.classificationConfidence >= 0.4 ? 'bg-yellow-100 text-yellow-700' : 'bg-red-100 text-red-700'}`}>
                    {Math.round(submission.sourceMetadata.classificationConfidence * 100)}% confidence
                  </span>
                )}
                {submission.sourceMetadata.timeSensitivity && (
                  <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-blue-50 text-blue-600 capitalize">
                    {submission.sourceMetadata.timeSensitivity.replace('_', ' ')}
                  </span>
                )}
              </div>
              {submission.sourceMetadata.summary && (
                <p className="text-sm leading-relaxed text-foreground">{submission.sourceMetadata.summary}</p>
              )}
              {submission.sourceMetadata.categoryTags && submission.sourceMetadata.categoryTags.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {submission.sourceMetadata.categoryTags.map((tag) => (
                    <Badge key={tag} variant="secondary" className="text-xs">{tag}</Badge>
                  ))}
                </div>
              )}
            </>
          )}

          {/* Meta row */}
          <div className="flex flex-wrap gap-x-6 gap-y-1 text-xs text-muted-foreground">
            <span>Source: <span className="font-medium text-foreground capitalize">{submission.source}</span></span>
            <span>Submitted {formatDate(submission.submittedAt)}</span>
            {submission.processingCompletedAt && (
              <span>Completed {formatDate(submission.processingCompletedAt)}</span>
            )}
            {submission.retryCount > 0 && (
              <span>Retries: <span className="font-medium text-foreground">{submission.retryCount}</span></span>
            )}
          </div>

          {submission.statusReason && (
            <div className="p-2 rounded bg-red-50 border border-red-100 text-xs text-red-700">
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
            <Button size="sm" variant="outline" asChild>
              <Link href={`/submissions/${id}/package`}>View package</Link>
            </Button>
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

      {/* Source metadata is now inline in the header card above */}

      {/* Gap Analysis Summary — shown when at least one process has a gap report */}
      {submission.processes.some((p: ProcessData) => p.gapReports && p.gapReports.length > 0) && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">Gap Analysis Summary</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-3">
              {submission.processes
                .filter((p: ProcessData) => p.gapReports && p.gapReports.length > 0)
                .map((p: ProcessData) => {
                  const report = p.gapReports![p.gapReports!.length - 1];
                  const score = parseFloat(report.completenessScore);
                  const pct = Math.round(score * 100);
                  const post = p.postResearchCompleteness ?? null;
                  const postPct = post != null ? Math.round(post * 100) : null;
                  const blocking = report.gaps.filter((g: GapData) => g.severity >= 4).length;
                  const total = report.gaps.length;

                  return (
                    <div key={p.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                      <div className="flex-1 min-w-[10rem] truncate font-medium">{p.name}</div>
                      <div className="flex flex-wrap items-center gap-2">
                        <div className="w-16 h-2 bg-muted rounded-full overflow-hidden">
                          <div
                            className={`h-full rounded-full ${score >= 0.7 ? 'bg-green-500' : score >= 0.4 ? 'bg-yellow-500' : 'bg-red-500'}`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                        <span className="w-8 text-right font-semibold">{pct}%</span>
                        {postPct != null && (
                          <>
                            <span className="text-muted-foreground" aria-hidden>→</span>
                            <div className="w-16 h-2 bg-muted rounded-full overflow-hidden">
                              <div
                                className="h-full rounded-full bg-emerald-500"
                                style={{ width: `${postPct}%` }}
                              />
                            </div>
                            <span className="w-8 text-right font-semibold text-emerald-700">{postPct}%</span>
                          </>
                        )}
                        <span className="text-muted-foreground">{total} gaps</span>
                        {blocking > 0 && (
                          <Badge variant="destructive" className="text-[10px]">
                            {blocking} blocking
                          </Badge>
                        )}
                      </div>
                    </div>
                  );
                })}
            </div>

            {/* Aggregate before → after across processes (post-research only) */}
            {(() => {
              const analyzed = submission.processes.filter(
                (p: ProcessData) => p.gapReports && p.gapReports.length > 0,
              );
              const withPost = analyzed.filter(
                (p: ProcessData) => p.postResearchCompleteness != null,
              );
              if (withPost.length === 0) return null;
              const avg = (nums: number[]) =>
                Math.round((nums.reduce((s, n) => s + n, 0) / nums.length) * 100);
              const avgInitial = avg(
                analyzed.map((p: ProcessData) =>
                  parseFloat(p.gapReports![p.gapReports!.length - 1].completenessScore),
                ),
              );
              const avgPost = avg(
                analyzed.map((p: ProcessData) =>
                  p.postResearchCompleteness != null
                    ? p.postResearchCompleteness
                    : parseFloat(p.gapReports![p.gapReports!.length - 1].completenessScore),
                ),
              );
              return (
                <div className="mt-3 pt-3 border-t flex flex-wrap items-center gap-2 text-xs">
                  <span className="font-medium">Overall completeness</span>
                  <span className="text-muted-foreground">avg across {analyzed.length} processes:</span>
                  <span className="font-semibold">{avgInitial}%</span>
                  <span className="font-normal text-muted-foreground">initial</span>
                  <span className="text-muted-foreground" aria-hidden>→</span>
                  <span className="font-semibold text-emerald-700">{avgPost}%</span>
                  <span className="font-normal text-muted-foreground">with research</span>
                </div>
              );
            })()}

            {/* Next phase guidance */}
            {submission.status === 'analyzed' && (
              <div className="mt-4 p-3 rounded-md bg-blue-50 border border-blue-100">
                <p className="text-xs text-blue-800 font-medium">
                  All processes analyzed. The next phase is <strong>RESEARCH</strong> — resolving identified gaps through automated research.
                </p>
                <p className="text-[10px] text-blue-600 mt-1">
                  Research auto-triggers when the n8n RESEARCH workflow is configured. Gaps marked &quot;experiment_only&quot; are skipped.
                </p>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Processes */}
      {submission.processes.length === 0 ? (
        <div className="text-sm text-muted-foreground text-center py-6 border rounded-md border-dashed">
          {submission.status === 'queued'
            ? 'Queued for processing…'
            : submission.status === 'processing'
            ? 'Extraction in progress… this page updates automatically.'
            : 'No processes extracted yet.'}
        </div>
      ) : (
        <div>
          <div className="flex flex-wrap items-center gap-2 mb-3">
            <h2 className="text-sm font-semibold">
              {submission.processes.length === 1
                ? '1 process extracted'
                : `${submission.processes.length} processes extracted`}
            </h2>
            <span className="text-xs text-muted-foreground">from this source</span>
            {(() => {
              const pending = submission.processes.filter((p) => p.analyzeStatus !== 'completed');
              const inProgress = submission.processes.some((p) => p.analyzeStatus === 'queued' || p.analyzeStatus === 'processing');
              if (pending.length === 0) return null;
              if (inProgress || analyzeAllLoading) {
                const done = submission.processes.filter((p) => p.analyzeStatus === 'completed').length;
                return (
                  <Badge variant="outline" className="ml-auto text-xs border-yellow-300 text-yellow-700 bg-yellow-50 animate-pulse">
                    Analyzing… {done}/{submission.processes.length} complete
                  </Badge>
                );
              }
              return (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={handleAnalyzeAll}
                  className="ml-auto"
                >
                  Analyze All ({pending.length} remaining)
                </Button>
              );
            })()}
          </div>

          {submission.processes.length === 1 ? (
            <Card>
              <CardContent className="pt-6">
                <ProcessCard
                  process={submission.processes[0]}
                  submissionId={id}
                  onRefresh={fetchSubmission}
                />
              </CardContent>
            </Card>
          ) : (
            <Tabs defaultValue="0">
              <div className="mb-4 overflow-x-auto">
                <TabsList className="w-max justify-start">
                  {submission.processes.map((proc, i) => {
                    const depth = parseFloat(proc.depthScore);
                    return (
                      <TabsTrigger key={proc.id} value={String(i)} className="gap-1.5 max-w-[260px]">
                        <span className="truncate">{proc.name}</span>
                        <span className={`inline-block w-2 h-2 shrink-0 rounded-full ${depthColor(depth)}`} />
                      </TabsTrigger>
                    );
                  })}
                </TabsList>
              </div>
              {submission.processes.map((proc, i) => (
                <TabsContent key={proc.id} value={String(i)}>
                  <Card>
                    <CardContent className="pt-6">
                      <ProcessCard process={proc} submissionId={id} onRefresh={fetchSubmission} />
                    </CardContent>
                  </Card>
                </TabsContent>
              ))}
            </Tabs>
          )}
        </div>
      )}

      {/* ─── Research Dossiers ─────────────────────────────────────────── */}
      {showResearch && researchData && researchData.dossiers && researchData.dossiers.length > 0 && (
        <Card>
          <CardHeader className="py-3 px-4">
            <CardTitle className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
              Research Dossiers ({researchData.dossiers.length})
            </CardTitle>
          </CardHeader>
          <CardContent className="px-4 pb-4 pt-0 space-y-4">
            {researchData.dossiers.map((dossier) => (
              <details key={dossier.id} className="rounded-md border">
                <summary className="cursor-pointer px-3 py-2 select-none hover:bg-muted/50">
                  <div className="inline-flex flex-wrap items-center gap-x-2 gap-y-1 w-[calc(100%-1.25rem)] align-top">
                    <span className="text-sm font-medium">
                      {dossier.gap
                        ? truncateText(dossier.gap.gap_description, 140)
                        : dossier.gapTitle || 'Research Dossier'}
                    </span>
                    {dossier.gap && (
                      <span className="inline-flex flex-wrap items-center gap-1.5">
                        {gapTypeBadge(dossier.gap.gap_type)}
                        {severityBadge(dossier.gap.severity)}
                        {coverageBadge(dossier.overallCoverage)}
                        {dossier.gap.process_number != null && dossier.gap.process_name && (
                          <span className="text-[10px] text-muted-foreground">
                            P{dossier.gap.process_number} — {dossier.gap.process_name}
                          </span>
                        )}
                      </span>
                    )}
                    <span className="text-xs text-muted-foreground ml-auto">
                      {dossier.sources.length} source{dossier.sources.length !== 1 ? 's' : ''}
                    </span>
                  </div>
                </summary>
                <div className="px-3 pb-3 space-y-3">
                  {dossier.gap && dossier.gap.gap_description.length > 140 && (
                    <p className="text-xs text-muted-foreground leading-relaxed">
                      <span className="font-medium">Gap: </span>{dossier.gap.gap_description}
                    </p>
                  )}
                  {(dossier.summary || dossier.synthesisNotes) && (
                    <p className="text-sm text-foreground leading-relaxed">
                      {dossier.summary || dossier.synthesisNotes}
                    </p>
                  )}

                  {/* Sources */}
                  {dossier.sources.length > 0 && (
                    <div>
                      <h5 className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-1.5">Sources</h5>
                      <div className="space-y-1.5">
                        {dossier.sources.map((src, i) => (
                          <div key={i} className="flex items-center gap-2 text-xs">
                            <a href={src.url} target="_blank" rel="noopener noreferrer" className="text-blue-600 hover:underline truncate flex-1 min-w-0">
                              {src.title || src.url}
                            </a>
                            {src.credibilityScore != null && (
                              <Badge variant="outline" className="text-[10px] flex-shrink-0">
                                {Math.round(src.credibilityScore * 100)}% credible
                              </Badge>
                            )}
                            {src.sourceType && (
                              <span className="text-muted-foreground flex-shrink-0 capitalize">{src.sourceType}</span>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Conflicts */}
                  {dossier.conflicts.length > 0 && (
                    <div>
                      <h5 className="text-xs font-semibold text-amber-700 uppercase tracking-wide mb-1.5">Conflicts Detected</h5>
                      <div className="space-y-2">
                        {dossier.conflicts.map((conflict, i) => (
                          <div key={i} className="rounded border border-amber-200 bg-amber-50/50 p-2 space-y-1">
                            <p className="text-xs font-medium text-amber-800">{conflict.claim}</p>
                            <p className="text-[10px] text-muted-foreground">
                              Sources: {conflict.sources.join(', ')}
                            </p>
                            {conflict.resolution && (
                              <p className="text-xs text-foreground">
                                <span className="font-medium">Resolution: </span>{conflict.resolution}
                              </p>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </details>
            ))}
          </CardContent>
        </Card>
      )}

      {/* ─── Execution Playbooks ────────────────────────────────────────── */}
      {showPlaybook && playbookData && playbookData.playbooks && playbookData.playbooks.length > 0 && (
        <Card>
          <CardHeader className="py-3 px-4">
            <CardTitle className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
              Execution Playbooks ({playbookData.playbooks.length})
            </CardTitle>
          </CardHeader>
          <CardContent className="px-4 pb-4 pt-0 space-y-4">
            {playbookData.playbooks.map((playbook) => {
              const autoSteps = playbook.steps.filter((s) => s.automationTier === 'full_auto');
              const semiSteps = playbook.steps.filter((s) => s.automationTier === 'semi_auto');
              const manualSteps = playbook.steps.filter((s) => s.automationTier === 'manual');
              const totalCost = playbook.steps.reduce((sum, s) => sum + (s.estimatedCostUsd ? parseFloat(s.estimatedCostUsd) : 0), 0);

              return (
                <div key={playbook.id} className="rounded-md border p-4 space-y-3">
                  {/* Header */}
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <h4 className="text-sm font-semibold">{playbook.name}</h4>
                      <span className="text-[10px] text-muted-foreground">v{playbook.version}</span>
                    </div>
                    <Badge variant="outline" className="text-[10px] capitalize">
                      {(playbook.status ?? '').replace('_', ' ')}
                    </Badge>
                  </div>

                  {/* Summary bar */}
                  <div className="flex flex-wrap gap-3 text-xs">
                    {playbook.budgetCapUsd && (
                      <span className="text-muted-foreground">Budget: <span className="font-medium text-foreground">${parseFloat(playbook.budgetCapUsd).toFixed(2)}</span></span>
                    )}
                    {playbook.timeBudgetDays != null && (
                      <span className="text-muted-foreground">Time: <span className="font-medium text-foreground">{playbook.timeBudgetDays}d</span></span>
                    )}
                    {totalCost > 0 && (
                      <span className="text-muted-foreground">Est. cost: <span className="font-medium text-foreground">${totalCost.toFixed(2)}</span></span>
                    )}
                    <span className="text-muted-foreground">
                      Steps: <span className="font-medium text-green-700">{autoSteps.length} auto</span>
                      {' / '}<span className="font-medium text-yellow-700">{semiSteps.length} semi</span>
                      {' / '}<span className="font-medium text-gray-600">{manualSteps.length} manual</span>
                    </span>
                  </div>

                  {/* MVT */}
                  {playbook.mvt && (
                    <div className="rounded border bg-blue-50/50 border-blue-100 p-2.5 space-y-1">
                      <h5 className="text-xs font-semibold text-blue-800">Minimum Viable Test</h5>
                      <p className="text-xs text-foreground">{playbook.mvt.coreAssumption}</p>
                      <div className="flex flex-wrap gap-3 text-[10px] text-muted-foreground mt-1">
                        <span>Type: <span className="font-medium capitalize">{(playbook.mvt.testType ?? '').replace('_', ' ')}</span></span>
                        {playbook.mvt.successThreshold && (
                          <span className="text-green-700">Success: {playbook.mvt.successThreshold}</span>
                        )}
                        {playbook.mvt.failureThreshold && (
                          <span className="text-red-700">Failure: {playbook.mvt.failureThreshold}</span>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Steps table */}
                  {playbook.steps.length > 0 && (
                    <div className="overflow-x-auto">
                      <table className="w-full min-w-[520px] text-xs border-collapse">
                        <thead>
                          <tr className="border-b text-left text-muted-foreground">
                            <th className="py-1.5 pr-2 w-8">#</th>
                            <th className="py-1.5 pr-2">Action</th>
                            <th className="py-1.5 pr-2 w-20 text-center">Tier</th>
                            <th className="py-1.5 pr-2 w-44">Tools</th>
                            <th className="py-1.5 w-16 text-right">Cost</th>
                          </tr>
                        </thead>
                        <tbody>
                          {playbook.steps.map((step) => (
                            <tr key={step.stepNumber} className="border-b border-dashed last:border-0 align-top">
                              <td className="py-1.5 pr-2 text-muted-foreground font-mono">{step.stepNumber}</td>
                              <td className="py-1.5 pr-2">
                                <span className="font-medium">{step.title}</span>
                              </td>
                              <td className="py-1.5 pr-2 text-center">
                                <Badge variant="outline" className={`text-[9px] ${AUTOMATION_TIER_COLORS[step.automationTier] || ''}`}>
                                  {step.automationTier === 'full_auto' ? 'auto' : step.automationTier === 'semi_auto' ? 'semi' : 'manual'}
                                </Badge>
                              </td>
                              <td className="py-1.5 pr-2 text-muted-foreground">
                                {step.toolsRequired && step.toolsRequired.length > 0
                                  ? step.toolsRequired.join(', ')
                                  : '—'}
                              </td>
                              <td className="py-1.5 text-right font-mono">
                                {step.estimatedCostUsd && parseFloat(step.estimatedCostUsd) > 0
                                  ? `$${parseFloat(step.estimatedCostUsd).toFixed(2)}`
                                  : '—'}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}

                  {/* Approve / Reject buttons */}
                  {(playbook.status === 'draft' || playbook.status === 'pending_approval') && (
                    <div className="flex gap-2 pt-1">
                      <Button size="sm" disabled title="Playbook approval coming soon">Approve Playbook</Button>
                      <Button size="sm" variant="destructive" disabled title="Playbook rejection coming soon">Reject Playbook</Button>
                    </div>
                  )}
                </div>
              );
            })}
          </CardContent>
        </Card>
      )}

      {/* ─── Execution Progress ────────────────────────────────────────── */}
      {showExecution && (
        <Card>
          <CardHeader className="py-3 px-4">
            <CardTitle className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
              Execution Progress
            </CardTitle>
          </CardHeader>
          <CardContent className="px-4 pb-4 pt-0">
            {submission.status === 'executing' ? (
              <div className="flex items-center gap-2 text-sm text-indigo-700 bg-indigo-50 rounded-md p-3 border border-indigo-100">
                <svg className="animate-spin h-4 w-4 flex-shrink-0" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                </svg>
                <span>Execution in progress... this page updates automatically.</span>
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">
                Execution completed. See diagnosis and monitoring sections for results.
              </p>
            )}
          </CardContent>
        </Card>
      )}

      {/* ─── Performance Report / Monitoring ───────────────────────────── */}
      {showMonitoring && (
        <Card>
          <CardHeader className="py-3 px-4">
            <CardTitle className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
              Performance Monitoring
            </CardTitle>
          </CardHeader>
          <CardContent className="px-4 pb-4 pt-0">
            {submission.status === 'monitoring' ? (
              <div className="flex items-center gap-2 text-sm text-violet-700 bg-violet-50 rounded-md p-3 border border-violet-100">
                <svg className="animate-spin h-4 w-4 flex-shrink-0" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                </svg>
                <span>Monitoring in progress... collecting performance data.</span>
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">
                Observation window completed. See diagnosis for conclusions.
              </p>
            )}
          </CardContent>
        </Card>
      )}

      {/* ─── Diagnosis ─────────────────────────────────────────────────── */}
      {showDiagnosis && diagnosisData && (
        <Card>
          <CardHeader className="py-3 px-4">
            <CardTitle className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
              Diagnosis
            </CardTitle>
          </CardHeader>
          <CardContent className="px-4 pb-4 pt-0 space-y-4">
            {/* Classification + Recommendation badges */}
            <div className="flex flex-wrap gap-2">
              <Badge className={`${CLASSIFICATION_COLORS[diagnosisData.classification] || 'bg-gray-100 text-gray-700'}`}>
                {(diagnosisData.classification ?? '').replace('_', ' ')}
              </Badge>
              <Badge className={`${RECOMMENDATION_COLORS[diagnosisData.recommendation] || 'bg-gray-100 text-gray-700'}`}>
                Rec: {diagnosisData.recommendation}
              </Badge>
              {diagnosisData.regressionDetected && (
                <Badge className="bg-red-200 text-red-800">Regression Detected</Badge>
              )}
            </div>

            {/* Summary */}
            {diagnosisData.summary && (
              <p className="text-sm text-foreground leading-relaxed">{diagnosisData.summary}</p>
            )}

            {/* Hypotheses */}
            {diagnosisData.hypotheses.length > 0 && (
              <div>
                <h5 className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-2">
                  Hypotheses ({diagnosisData.hypotheses.length})
                </h5>
                <div className="space-y-2">
                  {diagnosisData.hypotheses.map((h, i) => (
                    <div key={i} className="rounded-md border p-3 space-y-1.5">
                      <p className="text-sm">{h.hypothesis}</p>
                      <div className="flex items-center gap-2">
                        <span className="text-[10px] text-muted-foreground w-10 flex-shrink-0">
                          {Math.round(h.confidence * 100)}%
                        </span>
                        <div className="flex-1 h-1.5 bg-muted rounded-full overflow-hidden">
                          <div
                            className={`h-full rounded-full ${h.confidence >= 0.7 ? 'bg-green-500' : h.confidence >= 0.4 ? 'bg-yellow-500' : 'bg-red-500'}`}
                            style={{ width: `${Math.round(h.confidence * 100)}%` }}
                          />
                        </div>
                      </div>
                      {h.evidence && (
                        <p className="text-xs text-muted-foreground">{h.evidence}</p>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Change Requests */}
            {diagnosisData.changeRequests.length > 0 && (
              <div>
                <h5 className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-2">
                  Change Requests ({diagnosisData.changeRequests.length})
                </h5>
                <div className="space-y-1.5">
                  {diagnosisData.changeRequests.map((cr) => (
                    <div key={cr.id} className="flex items-start gap-2 text-xs rounded border p-2">
                      <Badge variant="outline" className="text-[10px] capitalize flex-shrink-0">
                        {(cr.changeType ?? '').replace('_', ' ')}
                      </Badge>
                      <span className="flex-1">{cr.description}</span>
                      <Badge variant="outline" className="text-[10px] capitalize flex-shrink-0">
                        {(cr.status ?? '').replace('_', ' ')}
                      </Badge>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* ─── Iteration Timeline ────────────────────────────────────────── */}
      {timelineData && timelineData.events && timelineData.events.length > 0 && (
        <details>
          <summary className="cursor-pointer text-sm font-semibold select-none py-2 hover:text-foreground text-muted-foreground">
            Iteration Timeline ({timelineData.events.length} event{timelineData.events.length !== 1 ? 's' : ''})
          </summary>
          <Card className="mt-2">
            <CardContent className="py-3 px-4">
              <div className="space-y-1">
                {timelineData.events.map((evt) => (
                  <div key={evt.id} className="flex items-start gap-3 text-xs py-1.5">
                    <span className="font-mono flex-shrink-0 w-[70px] text-muted-foreground">
                      {formatTime(evt.timestamp)}
                    </span>
                    <Badge variant="outline" className="text-[9px] flex-shrink-0 capitalize">
                      {evt.phase}
                    </Badge>
                    <span className="flex-1 min-w-0">
                      <span className="font-medium">{(evt.eventType ?? '').replace('_', ' ')}</span>
                      {evt.description && (
                        <span className="text-muted-foreground ml-1">— {evt.description}</span>
                      )}
                    </span>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        </details>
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
