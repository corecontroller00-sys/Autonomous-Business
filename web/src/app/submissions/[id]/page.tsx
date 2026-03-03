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
  claimedProcessSteps: ProcessStep[];
  claimedMetrics: Metric[];
  toolsMentioned: Tool[];
  assumptions: Assumption[];
  categoryTags: CategoryTag[];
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

// ─── Idea Model Card ──────────────────────────────────────────────────────────

function IdeaModelCard({ idea }: { idea: IdeaModel }) {
  const confidence = idea.classificationConfidence
    ? Math.round(parseFloat(idea.classificationConfidence) * 100)
    : null;

  return (
    <div className="space-y-6">
      {/* Summary */}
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
        </div>
        {idea.summary && (
          <p className="text-sm leading-relaxed text-foreground">{idea.summary}</p>
        )}
      </div>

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

  useEffect(() => {
    fetchSubmission();
    // Poll while processing
    const interval = setInterval(() => {
      if (submission?.status === 'queued' || submission?.status === 'processing') {
        fetchSubmission();
      }
    }, 5000);
    return () => clearInterval(interval);
  }, [fetchSubmission, submission?.status]);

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
                {submission.url}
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
          {submission.status === 'queued' || submission.status === 'processing'
            ? 'Processing… check back in a moment.'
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
                <IdeaModelCard idea={submission.ideaModels[0]} />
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
                      <IdeaModelCard idea={idea} />
                    </CardContent>
                  </Card>
                </TabsContent>
              ))}
            </Tabs>
          )}
        </div>
      )}
    </div>
  );
}
