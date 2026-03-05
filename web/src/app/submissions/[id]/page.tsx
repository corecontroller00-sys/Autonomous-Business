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
  | 'pending_validation' | 'queued' | 'processing' | 'ingested'
  | 'pending_review' | 'approved' | 'rejected' | 'unprocessable' | 'failed'
  | 'researched' | 'synthesized' | 'executing' | 'monitoring'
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

interface ResearchDossier {
  id: string;
  gapId: string | null;
  gapTitle: string | null;
  summary: string | null;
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
  'INGEST', 'ANALYZE', 'RESEARCH', 'SYNTHESIZE', 'EXECUTE', 'MONITOR', 'DIAGNOSE', 'DONE',
] as const;

/** Map submission status to the pipeline phase that is active or completed. */
function statusToPhaseIndex(status: SubmissionStatus): number {
  switch (status) {
    case 'pending_validation': case 'queued': case 'processing': return 0;
    case 'ingested': case 'pending_review': case 'approved': return 1;
    case 'researched': return 2;
    case 'synthesized': return 3;
    case 'executing': return 4;
    case 'monitoring': return 5;
    case 'diagnosed': return 6;
    case 'succeeded': return 7;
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
  pending_review: 'bg-purple-100 text-purple-700',
  approved: 'bg-green-200 text-green-800',
  rejected: 'bg-red-100 text-red-700',
  unprocessable: 'bg-orange-100 text-orange-700',
  failed: 'bg-red-200 text-red-800',
  researched: 'bg-teal-100 text-teal-700',
  synthesized: 'bg-cyan-100 text-cyan-700',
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

function AnalyzeButton({ processId, analyzeStatus }: { processId: string; analyzeStatus?: string }) {
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState(analyzeStatus ?? 'pending');

  const isActive = status === 'queued' || status === 'processing';
  const isCompleted = status === 'completed';

  async function handleAnalyze() {
    setLoading(true);
    try {
      const res = await fetch(`/api/processes/${processId}/analyze`, { method: 'POST' });
      if (res.ok) {
        setStatus('queued');
      }
    } finally {
      setLoading(false);
    }
  }

  if (isCompleted) {
    return (
      <Badge variant="outline" className="text-xs border-green-300 text-green-700 bg-green-50">
        Analysis complete
      </Badge>
    );
  }

  if (isActive) {
    return (
      <Badge variant="outline" className="text-xs border-yellow-300 text-yellow-700 bg-yellow-50 animate-pulse">
        {status === 'queued' ? 'Queued for analysis…' : 'Analyzing…'}
      </Badge>
    );
  }

  return (
    <Button size="sm" variant="outline" onClick={handleAnalyze} disabled={loading}>
      {loading ? 'Triggering…' : status === 'failed' ? 'Retry Analysis' : 'Analyze'}
    </Button>
  );
}

function ProcessCard({ process }: { process: ProcessData }) {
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

        {/* Analyze button */}
        <div className="mt-3">
          <AnalyzeButton processId={process.id} analyzeStatus={process.analyzeStatus} />
        </div>
      </div>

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
                  <div className="rounded border overflow-hidden">
                    <table className="w-full text-xs">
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

  // Poll while submission is actively processing
  const shouldPoll =
    submission?.status === 'queued' ||
    submission?.status === 'processing' ||
    submission?.status === 'executing';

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
    'researched', 'synthesized', 'executing', 'monitoring', 'diagnosed', 'succeeded',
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
      .then((data) => { if (data) setResearchData(data); })
      .catch(() => {});
  }, [id, submission?.status, showResearch]); // eslint-disable-line react-hooks/exhaustive-deps

  // Fetch playbooks
  useEffect(() => {
    if (!submission || !showPlaybook) return;
    fetch(`/api/submissions/${id}/playbooks`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => { if (data) setPlaybookData(data); })
      .catch(() => {});
  }, [id, submission?.status, showPlaybook]); // eslint-disable-line react-hooks/exhaustive-deps

  // Fetch diagnosis
  useEffect(() => {
    if (!submission || !showDiagnosis) return;
    fetch(`/api/submissions/${id}/diagnosis`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => { if (data) setDiagnosisData(data); })
      .catch(() => {});
  }, [id, submission?.status, showDiagnosis]); // eslint-disable-line react-hooks/exhaustive-deps

  // Fetch timeline
  useEffect(() => {
    if (!submission) return;
    fetch(`/api/submissions/${id}/timeline`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => { if (data) setTimelineData(data); })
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
        <CardContent className="pt-0">
          <dl className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
            <div>
              <dt className="text-muted-foreground">Source</dt>
              <dd className="font-medium capitalize mt-0.5">{submission.source}</dd>
            </div>
            {submission.retryCount > 0 && (
              <div>
                <dt className="text-muted-foreground">Retry count</dt>
                <dd className="font-medium mt-0.5">{submission.retryCount}</dd>
              </div>
            )}
            <div>
              <dt className="text-muted-foreground">Status</dt>
              <dd className="font-medium mt-0.5 capitalize">{submission.status.replace('_', ' ')}</dd>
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

      {/* Timeline details */}
      <div className="flex flex-wrap gap-x-6 gap-y-1 text-xs text-muted-foreground">
        <span>Submitted {formatDate(submission.submittedAt)}</span>
        {submission.processingCompletedAt && (
          <span>Completed {formatDate(submission.processingCompletedAt)}</span>
        )}
      </div>

      {/* Source metadata */}
      {submission.sourceMetadata && submission.sourceMetadata.businessModelType && (
        <SourceMetadataSection meta={submission.sourceMetadata} />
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
          <div className="flex items-center gap-2 mb-3">
            <h2 className="text-sm font-semibold">
              {submission.processes.length === 1
                ? '1 process extracted'
                : `${submission.processes.length} processes extracted`}
            </h2>
            <span className="text-xs text-muted-foreground">from this source</span>
          </div>

          {submission.processes.length === 1 ? (
            <Card>
              <CardContent className="pt-6">
                <ProcessCard process={submission.processes[0]} />
              </CardContent>
            </Card>
          ) : (
            <Tabs defaultValue="0">
              <TabsList className="mb-4">
                {submission.processes.map((proc, i) => {
                  const depth = parseFloat(proc.depthScore);
                  return (
                    <TabsTrigger key={proc.id} value={String(i)} className="gap-1.5">
                      <span>{proc.name}</span>
                      <span className={`inline-block w-2 h-2 rounded-full ${depthColor(depth)}`} />
                    </TabsTrigger>
                  );
                })}
              </TabsList>
              {submission.processes.map((proc, i) => (
                <TabsContent key={proc.id} value={String(i)}>
                  <Card>
                    <CardContent className="pt-6">
                      <ProcessCard process={proc} />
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
                <summary className="cursor-pointer px-3 py-2 text-sm font-medium select-none hover:bg-muted/50 flex items-center justify-between">
                  <span>{dossier.gapTitle || 'Research Dossier'}</span>
                  <span className="text-xs text-muted-foreground ml-2">
                    {dossier.sources.length} source{dossier.sources.length !== 1 ? 's' : ''}
                  </span>
                </summary>
                <div className="px-3 pb-3 space-y-3">
                  {dossier.summary && (
                    <p className="text-sm text-foreground leading-relaxed">{dossier.summary}</p>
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

      {/* ─── Execution Playbook ────────────────────────────────────────── */}
      {showPlaybook && playbookData && playbookData.playbooks && playbookData.playbooks.length > 0 && (
        <Card>
          <CardHeader className="py-3 px-4">
            <CardTitle className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
              Execution Playbooks ({playbookData.playbooks.length})
            </CardTitle>
          </CardHeader>
          <CardContent className="px-4 pb-4 pt-0 space-y-4">
            {playbookData.playbooks.map((playbook) => (
              <div key={playbook.id} className="rounded-md border p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <h4 className="text-sm font-semibold">{playbook.name}</h4>
                    <span className="text-[10px] text-muted-foreground">v{playbook.version}</span>
                  </div>
                  <Badge variant="outline" className="text-[10px] capitalize">
                    {playbook.status.replace('_', ' ')}
                  </Badge>
                </div>

                {/* Budget & Time */}
                <div className="flex gap-4 text-xs text-muted-foreground">
                  {playbook.budgetCapUsd && (
                    <span>Budget: <span className="font-medium text-foreground">${parseFloat(playbook.budgetCapUsd).toFixed(2)}</span></span>
                  )}
                  {playbook.timeBudgetDays != null && (
                    <span>Time: <span className="font-medium text-foreground">{playbook.timeBudgetDays} day{playbook.timeBudgetDays !== 1 ? 's' : ''}</span></span>
                  )}
                </div>

                {/* MVT */}
                {playbook.mvt && (
                  <div className="rounded border bg-blue-50/50 border-blue-100 p-2.5 space-y-1">
                    <h5 className="text-xs font-semibold text-blue-800">Minimum Viable Test</h5>
                    <p className="text-xs text-foreground">{playbook.mvt.coreAssumption}</p>
                    <div className="flex flex-wrap gap-3 text-[10px] text-muted-foreground mt-1">
                      <span>Type: <span className="font-medium capitalize">{playbook.mvt.testType.replace('_', ' ')}</span></span>
                      {playbook.mvt.successThreshold && (
                        <span className="text-green-700">Success: {playbook.mvt.successThreshold}</span>
                      )}
                      {playbook.mvt.failureThreshold && (
                        <span className="text-red-700">Failure: {playbook.mvt.failureThreshold}</span>
                      )}
                    </div>
                  </div>
                )}

                {/* Steps */}
                {playbook.steps.length > 0 && (
                  <div>
                    <h5 className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-1.5">Steps</h5>
                    <ol className="space-y-2">
                      {playbook.steps.map((step) => (
                        <li key={step.stepNumber} className="flex gap-2 text-xs">
                          <span className="flex-shrink-0 w-5 h-5 rounded-full bg-muted flex items-center justify-center text-[10px] font-semibold mt-0.5">
                            {step.stepNumber}
                          </span>
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="font-medium">{step.title}</span>
                              <Badge variant="outline" className={`text-[9px] ${AUTOMATION_TIER_COLORS[step.automationTier] || ''}`}>
                                {step.automationTier.replace('_', ' ')}
                              </Badge>
                            </div>
                            <p className="text-muted-foreground mt-0.5">{step.description}</p>
                            {step.estimatedDuration && (
                              <span className="text-muted-foreground bg-muted px-1.5 py-0.5 rounded mt-0.5 inline-block">{step.estimatedDuration}</span>
                            )}
                          </div>
                        </li>
                      ))}
                    </ol>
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
            ))}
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
                {diagnosisData.classification.replace('_', ' ')}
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
                        {cr.changeType.replace('_', ' ')}
                      </Badge>
                      <span className="flex-1">{cr.description}</span>
                      <Badge variant="outline" className="text-[10px] capitalize flex-shrink-0">
                        {cr.status.replace('_', ' ')}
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
                      <span className="font-medium">{evt.eventType.replace('_', ' ')}</span>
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
