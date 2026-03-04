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
  | 'failed';

interface Submission {
  id: string;
  url: string;
  status: SubmissionStatus;
  source: string;
  submittedAt: string;
  idea_count?: number;
  furthest_stage?: string | null;
  analyzed_count?: number;
  title?: string | null;
}

const STAGE_COLORS: Record<string, string> = {
  ingest: 'bg-slate-100 text-slate-600',
  analyze: 'bg-indigo-100 text-indigo-700',
  research: 'bg-cyan-100 text-cyan-700',
  synthesize: 'bg-violet-100 text-violet-700',
  execute: 'bg-emerald-100 text-emerald-700',
  monitor: 'bg-amber-100 text-amber-700',
  diagnose: 'bg-orange-100 text-orange-700',
  iterate: 'bg-pink-100 text-pink-700',
};

interface SubmissionsResponse {
  data: Submission[];
  pagination: { total: number; limit: number; offset: number };
}

const STATUS_TABS = ['all', 'queued', 'processing', 'ingested', 'pending_review', 'failed'] as const;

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

function truncateUrl(url: string, max = 60): string {
  if (url.length <= max) return url;
  return url.slice(0, max) + '…';
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export default function DashboardPage() {
  const [submissions, setSubmissions] = useState<Submission[]>([]);
  const [total, setTotal] = useState(0);
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [loading, setLoading] = useState(true);

  const fetchSubmissions = useCallback(async () => {
    try {
      const params = new URLSearchParams({ limit: '50', offset: '0' });
      if (statusFilter !== 'all') params.set('status', statusFilter);
      const res = await fetch(`/api/submissions?${params}`);
      if (!res.ok) return;
      const data: SubmissionsResponse = await res.json();
      setSubmissions(data.data);
      setTotal(data.pagination.total);
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => {
    setLoading(true);
    fetchSubmissions();
    const interval = setInterval(fetchSubmissions, 5000);
    return () => clearInterval(interval);
  }, [fetchSubmissions]);

  return (
    <div className="space-y-4">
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
        <TabsList>
          {STATUS_TABS.map((s) => (
            <TabsTrigger key={s} value={s} className="capitalize text-xs">
              {s === 'all' ? 'All' : s.replace('_', ' ')}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      {loading ? (
        <div className="text-sm text-muted-foreground py-8 text-center">Loading…</div>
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
                <TableHead className="w-[40%]">Source</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Stage</TableHead>
                <TableHead>Ideas</TableHead>
                <TableHead>Source</TableHead>
                <TableHead>Submitted</TableHead>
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
                    <span className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-medium ${STATUS_COLORS[s.status]}`}>
                      {s.status.replace('_', ' ')}
                    </span>
                  </TableCell>
                  <TableCell>
                    {s.furthest_stage ? (
                      <span className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-medium capitalize ${STAGE_COLORS[s.furthest_stage] ?? 'bg-gray-100 text-gray-600'}`}>
                        {s.furthest_stage}
                      </span>
                    ) : (
                      <span className="text-muted-foreground text-xs">—</span>
                    )}
                  </TableCell>
                  <TableCell className="text-sm">
                    {s.idea_count != null && s.idea_count > 0 ? (
                      <div className="flex items-center gap-1.5">
                        <Badge variant="secondary">{s.idea_count}</Badge>
                        {s.analyzed_count != null && s.analyzed_count > 0 && (
                          <span className="text-[10px] text-indigo-600">{s.analyzed_count} analyzed</span>
                        )}
                      </div>
                    ) : (
                      <span className="text-muted-foreground">—</span>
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
