'use client';

import { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';

type SubmissionStatus =
  | 'pending_validation'
  | 'queued'
  | 'processing'
  | 'ingested'
  | 'pending_review'
  | 'approved'
  | 'rejected'
  | 'unprocessable'
  | 'failed'
  | 'researched'
  | 'synthesized'
  | 'executing'
  | 'monitoring'
  | 'diagnosed'
  | 'succeeded'
  | 'abandoned';

interface Submission {
  id: string;
  url: string;
  status: SubmissionStatus;
  source: string;
  submittedAt: string;
  process_count?: number;
  avg_depth_score?: number | null;
  title?: string | null;
  iteration?: number | null;
}

interface SubmissionsResponse {
  data: Submission[];
  pagination: { total: number; limit: number; offset: number };
}

interface ApprovalGatesResponse {
  pending: number;
}

const STATUS_TABS = [
  'all', 'queued', 'processing', 'ingested', 'pending_review',
  'executing', 'monitoring', 'diagnosed', 'succeeded', 'abandoned', 'failed',
] as const;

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

// Pipeline phases in order for the stepper
const PIPELINE_PHASES = [
  'INGEST',
  'ANALYZE',
  'RESEARCH',
  'SYNTHESIZE',
  'EXECUTE',
  'MONITOR',
  'DIAGNOSE',
  'DONE',
] as const;

// Map submission status to the pipeline phase index it has completed up to
function getPipelinePhaseIndex(status: SubmissionStatus): number {
  switch (status) {
    case 'pending_validation':
    case 'queued':
    case 'processing':
      return -1; // not yet through any phase
    case 'ingested':
    case 'pending_review':
    case 'approved':
      return 0; // INGEST complete
    case 'researched':
      return 2; // RESEARCH complete (implies ANALYZE done too)
    case 'synthesized':
      return 3; // SYNTHESIZE complete
    case 'executing':
      return 4; // in EXECUTE
    case 'monitoring':
      return 5; // in MONITOR
    case 'diagnosed':
      return 6; // DIAGNOSE complete
    case 'succeeded':
      return 7; // DONE
    case 'rejected':
    case 'unprocessable':
    case 'failed':
    case 'abandoned':
      return -2; // terminal/error state
    default:
      return -1;
  }
}

function PipelineStepper({ status }: { status: SubmissionStatus }) {
  const phaseIndex = getPipelinePhaseIndex(status);
  const isTerminal = phaseIndex === -2;

  return (
    <div className="flex items-center gap-0.5" title={PIPELINE_PHASES.map((p, i) => {
      if (isTerminal) return `${p}`;
      if (i <= phaseIndex) return `${p} (done)`;
      if (i === phaseIndex + 1) return `${p} (current)`;
      return p;
    }).join(' > ')}>
      {PIPELINE_PHASES.map((phase, i) => {
        let dotClass: string;
        if (isTerminal) {
          dotClass = 'bg-gray-300';
        } else if (i <= phaseIndex) {
          dotClass = 'bg-emerald-500';
        } else if (i === phaseIndex + 1) {
          dotClass = 'bg-amber-400 animate-pulse';
        } else {
          dotClass = 'bg-gray-300';
        }
        return (
          <span
            key={phase}
            className={`inline-block w-2 h-2 rounded-full ${dotClass}`}
            title={phase}
          />
        );
      })}
    </div>
  );
}

function truncateUrl(url: string, max = 60): string {
  if (url.length <= max) return url;
  return url.slice(0, max) + '\u2026';
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

type SortField = 'submittedAt' | 'depth';
type SortDir = 'asc' | 'desc';

const ITERATION_STATUSES: SubmissionStatus[] = ['executing', 'monitoring', 'diagnosed'];

export default function DashboardPage() {
  const [submissions, setSubmissions] = useState<Submission[]>([]);
  const [total, setTotal] = useState(0);
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [sortField, setSortField] = useState<SortField>('submittedAt');
  const [sortDir, setSortDir] = useState<SortDir>('desc');
  const [loading, setLoading] = useState(true);
  const [pendingApprovals, setPendingApprovals] = useState(0);

  const toggleSort = (field: SortField) => {
    if (sortField === field) {
      setSortDir((d) => (d === 'desc' ? 'asc' : 'desc'));
    } else {
      setSortField(field);
      setSortDir('desc');
    }
  };

  const fetchSubmissions = useCallback(async () => {
    try {
      const params = new URLSearchParams({ limit: '50', offset: '0' });
      if (statusFilter !== 'all') params.set('status', statusFilter);
      if (sortField === 'depth') {
        params.set('sort', 'depth');
        params.set('dir', sortDir);
      }
      const res = await fetch(`/api/submissions?${params}`);
      if (!res.ok) return;
      const data: SubmissionsResponse = await res.json();
      setSubmissions(data.data);
      setTotal(data.pagination.total);
    } finally {
      setLoading(false);
    }
  }, [statusFilter, sortField, sortDir]);

  // Fetch pending approval gates on mount
  useEffect(() => {
    async function fetchApprovals() {
      try {
        const res = await fetch('/api/approval-gates');
        if (!res.ok) return;
        const data: ApprovalGatesResponse = await res.json();
        setPendingApprovals(data.pending ?? 0);
      } catch {
        // silently ignore — approval-gates API may not exist yet
      }
    }
    fetchApprovals();
    const interval = setInterval(fetchApprovals, 15000);
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    setLoading(true);
    fetchSubmissions();
    const interval = setInterval(fetchSubmissions, 5000);
    return () => clearInterval(interval);
  }, [fetchSubmissions]);

  return (
    <div className="space-y-4">
      {/* Pending approvals banner */}
      {pendingApprovals > 0 && (
        <div className="flex items-center justify-between rounded-md border border-amber-300 bg-amber-50 px-4 py-2">
          <span className="text-sm font-medium text-amber-800">
            {pendingApprovals} approval{pendingApprovals !== 1 ? 's' : ''} pending
          </span>
          <Button asChild variant="outline" size="sm" className="h-7 text-xs border-amber-400 text-amber-800 hover:bg-amber-100">
            <Link href="/approvals">Review approvals</Link>
          </Button>
        </div>
      )}

      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold">Pipeline Dashboard</h1>
          <p className="text-sm text-muted-foreground">{total} total submissions</p>
        </div>
        <Button asChild size="sm">
          <Link href="/submit">+ Submit Idea</Link>
        </Button>
      </div>

      <Tabs value={statusFilter} onValueChange={setStatusFilter}>
        <TabsList className="flex-wrap h-auto gap-1">
          {STATUS_TABS.map((s) => (
            <TabsTrigger key={s} value={s} className="capitalize text-xs">
              {s === 'all' ? 'All' : s.replace('_', ' ')}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      {loading ? (
        <div className="text-sm text-muted-foreground py-8 text-center">Loading...</div>
      ) : submissions.length === 0 ? (
        <div className="text-sm text-muted-foreground py-8 text-center">
          No submissions found.{' '}
          <Link href="/submit" className="underline">Submit one.</Link>
        </div>
      ) : (
        <div className="rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-[30%]">Source</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Pipeline</TableHead>
                <TableHead>Processes</TableHead>
                <TableHead
                  className="cursor-pointer select-none hover:text-foreground"
                  onClick={() => toggleSort('depth')}
                >
                  Avg Depth{' '}
                  {sortField === 'depth' ? (sortDir === 'desc' ? '\u2193' : '\u2191') : '\u2195'}
                </TableHead>
                <TableHead>Source</TableHead>
                <TableHead
                  className="cursor-pointer select-none hover:text-foreground"
                  onClick={() => toggleSort('submittedAt')}
                >
                  Submitted{' '}
                  {sortField === 'submittedAt' ? (sortDir === 'desc' ? '\u2193' : '\u2191') : ''}
                </TableHead>
                <TableHead className="w-[60px]"></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {submissions.map((s) => (
                <TableRow key={s.id} className="cursor-pointer hover:bg-muted/50">
                  <TableCell className="max-w-xs">
                    <Link href={`/submissions/${s.id}`} className="block truncate hover:underline" title={s.url}>
                      {s.title ? (
                        <span className="text-sm">{s.title}</span>
                      ) : (
                        <span className="font-mono text-xs">{truncateUrl(s.url)}</span>
                      )}
                    </Link>
                  </TableCell>
                  <TableCell>
                    <div className="flex items-center gap-1.5">
                      <span className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-medium ${STATUS_COLORS[s.status]}`}>
                        {s.status.replace('_', ' ')}
                      </span>
                      {ITERATION_STATUSES.includes(s.status) && s.iteration != null && s.iteration > 0 && (
                        <Badge variant="outline" className="text-[10px] px-1 py-0 h-4">
                          iter {s.iteration}
                        </Badge>
                      )}
                    </div>
                  </TableCell>
                  <TableCell>
                    <PipelineStepper status={s.status} />
                  </TableCell>
                  <TableCell className="text-sm">
                    {s.process_count != null && s.process_count > 0 ? (
                      <Badge variant="secondary">{s.process_count}</Badge>
                    ) : (
                      <span className="text-muted-foreground">{'\u2014'}</span>
                    )}
                  </TableCell>
                  <TableCell className="text-sm">
                    {s.avg_depth_score != null ? (
                      <div className="flex items-center gap-1.5">
                        <div className="w-16 h-2 bg-muted rounded-full overflow-hidden">
                          <div
                            className={`h-full rounded-full ${
                              s.avg_depth_score >= 0.7 ? 'bg-emerald-500' :
                              s.avg_depth_score >= 0.4 ? 'bg-amber-500' : 'bg-red-500'
                            }`}
                            style={{ width: `${Math.round(s.avg_depth_score * 100)}%` }}
                          />
                        </div>
                        <span className="text-xs text-muted-foreground">{Math.round(s.avg_depth_score * 100)}%</span>
                      </div>
                    ) : (
                      <span className="text-muted-foreground text-xs">{'\u2014'}</span>
                    )}
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground capitalize">{s.source}</TableCell>
                  <TableCell className="text-xs text-muted-foreground whitespace-nowrap">{formatDate(s.submittedAt)}</TableCell>
                  <TableCell>
                    <Button asChild variant="ghost" size="sm" className="h-7 text-xs">
                      <Link href={`/submissions/${s.id}`}>View</Link>
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}
