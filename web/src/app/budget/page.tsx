'use client';

import { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

// ─── Types ────────────────────────────────────────────────────────────────────

interface Submission {
  id: string;
  url: string;
  status: string;
  title?: string | null;
}

interface BudgetData {
  submissionId: string;
  budgetCapUsd: number | null;
  totalSpendUsd: number;
  totalIterations: number;
  remainingBudgetUsd: number | null;
}

interface SubmissionBudget {
  submission: Submission;
  budget: BudgetData;
}

// ─── Constants ────────────────────────────────────────────────────────────────

const PIPELINE_STATUSES = [
  'executing',
  'monitoring',
  'diagnosed',
  'succeeded',
  'abandoned',
];

// ─── Helpers ──────────────────────────────────────────────────────────────────

function formatUsd(amount: number): string {
  return `$${amount.toFixed(2)}`;
}

function spendPercent(spend: number, cap: number | null): number {
  if (!cap || cap <= 0) return 0;
  return Math.min(Math.round((spend / cap) * 100), 100);
}

function progressColor(percent: number): string {
  if (percent >= 90) return 'bg-red-500';
  if (percent >= 70) return 'bg-amber-500';
  return 'bg-emerald-500';
}

function truncateUrl(url: string, max = 50): string {
  if (url.length <= max) return url;
  return url.slice(0, max) + '...';
}

// ─── Main Page ────────────────────────────────────────────────────────────────

export default function BudgetPage() {
  const [entries, setEntries] = useState<SubmissionBudget[]>([]);
  const [loading, setLoading] = useState(true);

  const fetchBudgets = useCallback(async () => {
    try {
      // Fetch all submissions
      const subRes = await fetch('/api/submissions?limit=100');
      if (!subRes.ok) return;
      const subData = await subRes.json();
      const allSubmissions: Submission[] = subData.data ?? [];

      // Filter to pipeline statuses
      const pipelineSubmissions = allSubmissions.filter((s) =>
        PIPELINE_STATUSES.includes(s.status),
      );

      // Fetch budget for each
      const results: SubmissionBudget[] = [];
      await Promise.all(
        pipelineSubmissions.map(async (sub) => {
          try {
            const res = await fetch(`/api/submissions/${sub.id}/budget`);
            if (!res.ok) return;
            const budget: BudgetData = await res.json();
            results.push({ submission: sub, budget });
          } catch {
            // Skip submissions whose budget endpoint fails
          }
        }),
      );

      // Sort by total spend descending
      results.sort((a, b) => b.budget.totalSpendUsd - a.budget.totalSpendUsd);
      setEntries(results);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchBudgets();
  }, [fetchBudgets]);

  const globalSpend = entries.reduce(
    (sum, e) => sum + e.budget.totalSpendUsd,
    0,
  );
  const globalCap = entries.reduce(
    (sum, e) => sum + (e.budget.budgetCapUsd ?? 0),
    0,
  );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold">Budget Overview</h1>
        <p className="text-sm text-muted-foreground">
          Spend tracking across all active submissions
        </p>
      </div>

      {loading ? (
        <div className="text-sm text-muted-foreground py-8 text-center">
          Loading...
        </div>
      ) : entries.length === 0 ? (
        <div className="text-sm text-muted-foreground py-16 text-center border rounded-md border-dashed">
          No submissions with active budgets found.
        </div>
      ) : (
        <>
          {/* Global summary */}
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-semibold text-muted-foreground uppercase tracking-wide">
                Global Totals
              </CardTitle>
            </CardHeader>
            <CardContent className="pt-0">
              <div className="flex flex-wrap gap-6">
                <div>
                  <p className="text-xs text-muted-foreground">Total Spend</p>
                  <p className="text-2xl font-semibold">{formatUsd(globalSpend)}</p>
                </div>
                {globalCap > 0 && (
                  <>
                    <div>
                      <p className="text-xs text-muted-foreground">
                        Total Budget Cap
                      </p>
                      <p className="text-2xl font-semibold">
                        {formatUsd(globalCap)}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-muted-foreground">Remaining</p>
                      <p className="text-2xl font-semibold">
                        {formatUsd(globalCap - globalSpend)}
                      </p>
                    </div>
                  </>
                )}
                <div>
                  <p className="text-xs text-muted-foreground">Submissions</p>
                  <p className="text-2xl font-semibold">{entries.length}</p>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Per-submission budget cards */}
          <div className="grid grid-cols-1 gap-4">
            {entries.map(({ submission, budget }) => {
              const percent = spendPercent(
                budget.totalSpendUsd,
                budget.budgetCapUsd,
              );

              return (
                <Card key={submission.id}>
                  <CardContent className="py-4">
                    <div className="flex items-start justify-between gap-4 mb-3">
                      <div className="min-w-0 flex-1">
                        <Link
                          href={`/submissions/${submission.id}`}
                          className="text-sm font-medium hover:underline text-blue-600 block truncate"
                          title={submission.url}
                        >
                          {submission.title || truncateUrl(submission.url)}
                        </Link>
                        <span className="text-xs text-muted-foreground capitalize">
                          {submission.status.replace('_', ' ')}
                        </span>
                      </div>
                      <span className="text-xs text-muted-foreground whitespace-nowrap">
                        {budget.totalIterations} iteration
                        {budget.totalIterations !== 1 ? 's' : ''}
                      </span>
                    </div>

                    <div className="space-y-2">
                      {/* Progress bar */}
                      {budget.budgetCapUsd != null && budget.budgetCapUsd > 0 && (
                        <div className="flex items-center gap-3">
                          <div className="flex-1 h-2.5 bg-muted rounded-full overflow-hidden">
                            <div
                              className={`h-full rounded-full transition-all ${progressColor(percent)}`}
                              style={{ width: `${percent}%` }}
                            />
                          </div>
                          <span className="text-xs font-medium w-10 text-right">
                            {percent}%
                          </span>
                        </div>
                      )}

                      {/* Numbers */}
                      <div className="flex flex-wrap gap-x-6 gap-y-1 text-xs">
                        <div>
                          <span className="text-muted-foreground">Spend: </span>
                          <span className="font-medium">
                            {formatUsd(budget.totalSpendUsd)}
                          </span>
                        </div>
                        {budget.budgetCapUsd != null && (
                          <div>
                            <span className="text-muted-foreground">Cap: </span>
                            <span className="font-medium">
                              {formatUsd(budget.budgetCapUsd)}
                            </span>
                          </div>
                        )}
                        {budget.remainingBudgetUsd != null && (
                          <div>
                            <span className="text-muted-foreground">
                              Remaining:{' '}
                            </span>
                            <span
                              className={`font-medium ${
                                budget.remainingBudgetUsd < 0
                                  ? 'text-red-600'
                                  : ''
                              }`}
                            >
                              {formatUsd(budget.remainingBudgetUsd)}
                            </span>
                          </div>
                        )}
                      </div>
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
