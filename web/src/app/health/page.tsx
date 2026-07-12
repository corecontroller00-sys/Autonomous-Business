'use client';

import { useCallback, useEffect, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

// ─── Types ────────────────────────────────────────────────────────────────────

interface Snapshot {
  id: string;
  periodStart: string;
  periodEnd: string;
  metrics: SnapshotMetrics;
  createdAt: string;
}

interface SnapshotMetrics {
  submissionsLast24h?: number;
  gapStats?: { researchCoverage: number | null };
  gateStats?: {
    respondedByUser7d: number;
    respondedByAutopilot7d: number;
    medianResponseLatencySeconds: number | null;
  };
  costs?: { totalLast24h: number; errorRate24h: number | null };
  citations?: { verified: number; failed: number; unverified: number };
}

interface Suggestion {
  priority: number;
  area: string;
  observation: string;
  suggestion: string;
  evidence?: string;
}

interface Retrospective {
  id: string;
  periodStart: string;
  periodEnd: string;
  summary: string | null;
  suggestions: Suggestion[] | null;
  status: 'new' | 'acknowledged' | 'dismissed';
  createdAt: string;
}

// ─── Tile metric extractors ───────────────────────────────────────────────────

type Extractor = (m: SnapshotMetrics) => number | null;

const TILES: { label: string; extract: Extractor; format: (v: number) => string }[] = [
  {
    label: 'API error rate (24h)',
    extract: (m) => m.costs?.errorRate24h ?? null,
    format: (v) => `${(v * 100).toFixed(1)}%`,
  },
  {
    label: 'Cost / day',
    extract: (m) => m.costs?.totalLast24h ?? null,
    format: (v) => `$${v.toFixed(2)}`,
  },
  {
    label: 'Median gate latency',
    extract: (m) => m.gateStats?.medianResponseLatencySeconds ?? null,
    format: (v) => (v >= 3600 ? `${(v / 3600).toFixed(1)}h` : `${Math.round(v / 60)}m`),
  },
  {
    label: 'Autopilot share of approvals (7d)',
    extract: (m) => {
      const user = m.gateStats?.respondedByUser7d ?? 0;
      const auto = m.gateStats?.respondedByAutopilot7d ?? 0;
      return user + auto > 0 ? auto / (user + auto) : null;
    },
    format: (v) => `${(v * 100).toFixed(0)}%`,
  },
  {
    label: 'Research coverage (7d)',
    extract: (m) => m.gapStats?.researchCoverage ?? null,
    format: (v) => `${(v * 100).toFixed(0)}%`,
  },
  {
    label: 'Citation verification rate',
    extract: (m) => {
      const c = m.citations;
      if (!c) return null;
      const total = c.verified + c.failed + c.unverified;
      return total > 0 ? c.verified / total : null;
    },
    format: (v) => `${(v * 100).toFixed(0)}%`,
  },
];

// ─── Components ───────────────────────────────────────────────────────────────

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

/**
 * Trend tile: current value from the newest snapshot, delta vs the previous
 * one, plus a bar-style mini history over the last 14 snapshots.
 */
function TrendTile({
  label,
  snapshots,
  extract,
  format,
}: {
  label: string;
  snapshots: Snapshot[]; // newest first
  extract: Extractor;
  format: (v: number) => string;
}) {
  const values = snapshots.map((s) => extract(s.metrics));
  const current = values[0] ?? null;
  const previous = values[1] ?? null;

  const delta =
    current != null && previous != null && previous !== 0
      ? (current - previous) / Math.abs(previous)
      : null;

  // Oldest → newest for the mini bars
  const history = values.slice().reverse();
  const numeric = history.filter((v): v is number => v != null);
  const max = numeric.length > 0 ? Math.max(...numeric, 0) : 0;

  return (
    <Card>
      <CardHeader className="pb-1">
        <CardTitle className="text-xs font-medium text-muted-foreground">
          {label}
        </CardTitle>
      </CardHeader>
      <CardContent className="pt-0 space-y-2">
        <div className="flex items-baseline gap-2">
          <span className="text-xl font-semibold">
            {current != null ? format(current) : '—'}
          </span>
          {delta != null && (
            <span
              className={`text-xs font-medium ${
                delta > 0 ? 'text-amber-600' : delta < 0 ? 'text-emerald-600' : 'text-muted-foreground'
              }`}
            >
              {delta > 0 ? '+' : ''}
              {(delta * 100).toFixed(0)}% vs prev
            </span>
          )}
        </div>
        <div className="flex items-end gap-0.5 h-8" aria-hidden>
          {history.map((v, i) => (
            <div
              key={i}
              className="flex-1 rounded-sm bg-blue-200"
              style={{
                height:
                  v == null || max === 0
                    ? '2px'
                    : `${Math.max(8, (v / max) * 100)}%`,
                opacity: v == null ? 0.25 : 1,
              }}
              title={v != null ? format(v) : 'no data'}
            />
          ))}
        </div>
      </CardContent>
    </Card>
  );
}

const PRIORITY_COLORS: Record<number, string> = {
  1: 'bg-red-100 text-red-700 border-red-200',
  2: 'bg-orange-100 text-orange-700 border-orange-200',
  3: 'bg-amber-100 text-amber-700 border-amber-200',
  4: 'bg-blue-100 text-blue-700 border-blue-200',
  5: 'bg-slate-100 text-slate-700 border-slate-200',
};

function RetrospectiveCard({
  retro,
  onStatusChange,
  busy,
}: {
  retro: Retrospective;
  onStatusChange: (id: string, status: 'acknowledged' | 'dismissed') => void;
  busy: boolean;
}) {
  const suggestions = (retro.suggestions ?? [])
    .slice()
    .sort((a, b) => a.priority - b.priority);

  return (
    <Card>
      <CardHeader className="pb-2">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <CardTitle className="text-sm font-medium">
                Weekly Retrospective
              </CardTitle>
              <Badge
                variant="outline"
                className={
                  retro.status === 'new'
                    ? 'bg-blue-100 text-blue-700 border-blue-200'
                    : retro.status === 'acknowledged'
                    ? 'bg-emerald-100 text-emerald-700 border-emerald-200'
                    : 'bg-slate-100 text-slate-600 border-slate-200'
                }
              >
                {retro.status}
              </Badge>
            </div>
            <p className="text-xs text-muted-foreground">
              {formatDate(retro.periodStart)} – {formatDate(retro.periodEnd)}
            </p>
          </div>
          {retro.status === 'new' && (
            <div className="flex gap-2">
              <Button
                size="sm"
                disabled={busy}
                onClick={() => onStatusChange(retro.id, 'acknowledged')}
              >
                Acknowledge
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() => onStatusChange(retro.id, 'dismissed')}
              >
                Dismiss
              </Button>
            </div>
          )}
        </div>
      </CardHeader>
      <CardContent className="pt-0 space-y-3">
        {retro.summary && <p className="text-sm">{retro.summary}</p>}

        {suggestions.length > 0 && (
          <ul className="space-y-2">
            {suggestions.map((s, i) => (
              <li key={i} className="border rounded-md p-2.5 text-xs space-y-1">
                <div className="flex items-center gap-2">
                  <Badge
                    variant="outline"
                    className={PRIORITY_COLORS[s.priority] ?? PRIORITY_COLORS[5]}
                  >
                    P{s.priority}
                  </Badge>
                  <span className="font-medium capitalize">{s.area}</span>
                </div>
                <p className="text-muted-foreground">{s.observation}</p>
                <p className="font-medium">{s.suggestion}</p>
                {s.evidence && (
                  <p className="text-muted-foreground italic">Evidence: {s.evidence}</p>
                )}
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

// ─── Main Page ────────────────────────────────────────────────────────────────

export default function HealthPage() {
  const [snapshots, setSnapshots] = useState<Snapshot[]>([]);
  const [retros, setRetros] = useState<Retrospective[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const fetchData = useCallback(async () => {
    try {
      const [snapRes, retroRes] = await Promise.all([
        fetch('/api/health-snapshots?limit=14'),
        fetch('/api/retrospectives?limit=5'),
      ]);
      if (snapRes.ok) {
        const data = await snapRes.json();
        setSnapshots(data.snapshots ?? []);
      }
      if (retroRes.ok) {
        const data = await retroRes.json();
        setRetros(data.retrospectives ?? []);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  async function handleStatusChange(
    id: string,
    status: 'acknowledged' | 'dismissed',
  ) {
    setBusy(true);
    try {
      const res = await fetch(`/api/retrospectives/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status }),
      });
      if (res.ok) {
        setRetros((prev) => prev.map((r) => (r.id === id ? { ...r, status } : r)));
      }
    } finally {
      setBusy(false);
    }
  }

  const latestRetro = retros[0] ?? null;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold">Pipeline Health</h1>
        <p className="text-sm text-muted-foreground">
          Daily snapshots and the weekly retrospective. Suggestions are advisory
          only — nothing here is applied automatically.
        </p>
      </div>

      {loading ? (
        <div className="text-sm text-muted-foreground py-8 text-center">Loading...</div>
      ) : (
        <>
          {snapshots.length === 0 ? (
            <div className="text-sm text-muted-foreground py-10 text-center border rounded-md border-dashed">
              No health snapshots yet. The scheduler records one per day.
            </div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {TILES.map((tile) => (
                <TrendTile
                  key={tile.label}
                  label={tile.label}
                  snapshots={snapshots}
                  extract={tile.extract}
                  format={tile.format}
                />
              ))}
            </div>
          )}

          <div className="space-y-3">
            <h2 className="text-sm font-semibold">Latest Retrospective</h2>
            {latestRetro ? (
              <RetrospectiveCard
                retro={latestRetro}
                onStatusChange={handleStatusChange}
                busy={busy}
              />
            ) : (
              <div className="text-sm text-muted-foreground py-10 text-center border rounded-md border-dashed">
                No retrospectives yet. The scheduler runs one per week.
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
