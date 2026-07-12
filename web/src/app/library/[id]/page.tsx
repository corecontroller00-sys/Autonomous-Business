'use client';

import { use, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';

type LibraryStatus = 'candidate' | 'validated' | 'proven' | 'archived';

interface SnapshotStep {
  step_number: number;
  title: string;
  instruction: string;
  tips: string[] | null;
  gotchas: string[] | null;
  expected_duration: string | null;
  citation: { start: string | null; end: string | null; quote: string | null };
  confidence: number | null;
}

interface ContentSnapshot {
  steps: SnapshotStep[];
  techniques: { name: string; description: string }[];
  tools: { tool_name: string; purpose: string | null; is_required: boolean }[];
  common_mistakes: { mistake: string; consequence: string | null; fix: string | null }[];
  metrics: { metric_name: string; value: string; verified: boolean }[];
  decision_frameworks: { name: string; description: string; recommendation: string | null }[];
}

interface LibraryProcessDetail {
  id: string;
  name: string;
  summary: string | null;
  category: string;
  businessFunction: string;
  goal: string;
  expectedOutcome: string | null;
  prerequisites: string[] | null;
  contentSnapshot: ContentSnapshot;
  status: LibraryStatus;
  depthScore: string;
  citationVerificationRate: string | null;
  timesSuggested: number;
  timesApplied: number;
  timesSucceeded: number;
  promotedBy: string;
  promotedAt: string;
  curatorNotes: string | null;
  sourceSubmissionId: string;
  sourceProcessId: string;
  sourceUrl: string | null;
  sourceTitle: string | null;
  sourceChannel: string | null;
}

function StatusBadge({ status }: { status: LibraryStatus }) {
  switch (status) {
    case 'candidate':
      return <Badge variant="secondary">candidate</Badge>;
    case 'validated':
      return <Badge>validated</Badge>;
    case 'proven':
      return <Badge className="bg-emerald-600 text-white">proven</Badge>;
    case 'archived':
      return <Badge variant="outline">archived</Badge>;
  }
}

// Forward transition + archive available from each status
const NEXT_STATUS: Record<LibraryStatus, LibraryStatus | null> = {
  candidate: 'validated',
  validated: 'proven',
  proven: null,
  archived: null,
};

export default function LibraryDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  const [item, setItem] = useState<LibraryProcessDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState<number | null>(null);

  const fetchDetail = useCallback(async () => {
    try {
      const res = await fetch(`/api/library/${id}`);
      if (!res.ok) return;
      const data: LibraryProcessDetail = await res.json();
      setItem(data);
      setNotes(data.curatorNotes ?? '');
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    fetchDetail();
  }, [fetchDetail]);

  async function patch(body: Record<string, unknown>) {
    setSaving(true);
    try {
      const res = await fetch(`/api/library/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (res.ok) {
        await fetchDetail();
        setSavedAt(Date.now());
      }
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return <div className="text-sm text-muted-foreground py-8 text-center">Loading...</div>;
  }
  if (!item) {
    return (
      <div className="text-sm text-muted-foreground py-8 text-center">
        Library process not found.{' '}
        <Link href="/library" className="underline">Back to library</Link>
      </div>
    );
  }

  const snapshot = item.contentSnapshot;
  const nextStatus = NEXT_STATUS[item.status];

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <Link href="/library" className="text-xs text-muted-foreground hover:underline">
          &larr; Back to library
        </Link>
        <div className="flex items-start justify-between gap-4 mt-2">
          <div>
            <h1 className="text-xl font-semibold">{item.name}</h1>
            <p className="text-sm text-muted-foreground mt-1">{item.goal}</p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <StatusBadge status={item.status} />
            <Button asChild size="sm" variant="outline">
              <Link href={`/library/${item.id}/workflow`}>Design workflow</Link>
            </Button>
          </div>
        </div>
        {/* Provenance */}
        <p className="text-xs text-muted-foreground mt-2">
          Promoted by <span className="font-medium">{item.promotedBy}</span> on{' '}
          {new Date(item.promotedAt).toLocaleDateString()} &middot; from{' '}
          <Link
            href={`/submissions/${item.sourceSubmissionId}`}
            className="underline hover:text-foreground"
          >
            {item.sourceTitle ?? 'source submission'}
          </Link>
          {item.sourceChannel ? ` (${item.sourceChannel})` : ''} &middot; depth{' '}
          {Math.round(Number(item.depthScore) * 100)}%
          {item.citationVerificationRate != null &&
            ` · citations verified ${Math.round(Number(item.citationVerificationRate) * 100)}%`}
        </p>
      </div>

      {/* Status transitions */}
      <div className="flex flex-wrap items-center gap-2">
        {nextStatus && (
          <Button
            size="sm"
            disabled={saving}
            onClick={() => patch({ status: nextStatus })}
          >
            Mark {nextStatus}
          </Button>
        )}
        {item.status !== 'archived' && (
          <Button
            size="sm"
            variant="outline"
            disabled={saving}
            onClick={() => patch({ status: 'archived' })}
          >
            Archive
          </Button>
        )}
        {item.status === 'archived' && (
          <Button
            size="sm"
            variant="outline"
            disabled={saving}
            onClick={() => patch({ status: 'candidate' })}
          >
            Restore to candidate
          </Button>
        )}
        <span className="text-xs text-muted-foreground">
          Suggested {item.timesSuggested} &middot; Applied {item.timesApplied} &middot;
          Succeeded {item.timesSucceeded}
        </span>
      </div>

      {/* Overview */}
      <Card>
        <CardHeader>
          <CardTitle className="text-sm">Overview</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          {item.summary && item.summary !== item.goal && <p>{item.summary}</p>}
          {item.expectedOutcome && (
            <p>
              <span className="text-muted-foreground">Expected outcome:</span>{' '}
              {item.expectedOutcome}
            </p>
          )}
          {Array.isArray(item.prerequisites) && item.prerequisites.length > 0 && (
            <div>
              <span className="text-muted-foreground">Prerequisites:</span>
              <ul className="list-disc list-inside mt-1">
                {item.prerequisites.map((p, i) => (
                  <li key={i}>{p}</li>
                ))}
              </ul>
            </div>
          )}
          <p className="text-xs text-muted-foreground capitalize">
            Function: {item.businessFunction.replace(/_/g, ' ')} &middot; Category:{' '}
            {item.category.replace(/_/g, ' ')}
          </p>
        </CardContent>
      </Card>

      {/* Steps (read-only snapshot) */}
      {snapshot?.steps?.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">Steps ({snapshot.steps.length})</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {snapshot.steps.map((step) => (
              <div key={step.step_number} className="border-l-2 border-muted pl-3">
                <p className="text-sm font-medium">
                  {step.step_number}. {step.title}
                  {step.expected_duration && (
                    <span className="ml-2 text-xs font-normal text-muted-foreground">
                      ({step.expected_duration})
                    </span>
                  )}
                </p>
                <p className="text-sm text-muted-foreground mt-1">{step.instruction}</p>
                {Array.isArray(step.tips) && step.tips.length > 0 && (
                  <ul className="text-xs text-muted-foreground mt-1 list-disc list-inside">
                    {step.tips.map((tip, i) => (
                      <li key={i}>Tip: {tip}</li>
                    ))}
                  </ul>
                )}
                {Array.isArray(step.gotchas) && step.gotchas.length > 0 && (
                  <ul className="text-xs text-amber-700 mt-1 list-disc list-inside">
                    {step.gotchas.map((g, i) => (
                      <li key={i}>Gotcha: {g}</li>
                    ))}
                  </ul>
                )}
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {/* Techniques, tools, mistakes, metrics */}
      {(snapshot?.techniques?.length > 0 ||
        snapshot?.tools?.length > 0 ||
        snapshot?.common_mistakes?.length > 0 ||
        snapshot?.metrics?.length > 0) && (
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">Supporting content</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
            {snapshot.techniques?.length > 0 && (
              <div>
                <p className="font-medium text-xs uppercase text-muted-foreground mb-1">
                  Techniques
                </p>
                <ul className="space-y-1">
                  {snapshot.techniques.map((t, i) => (
                    <li key={i}>
                      <span className="font-medium">{t.name}:</span>{' '}
                      <span className="text-muted-foreground">{t.description}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {snapshot.tools?.length > 0 && (
              <div>
                <p className="font-medium text-xs uppercase text-muted-foreground mb-1">Tools</p>
                <div className="flex flex-wrap gap-1.5">
                  {snapshot.tools.map((t, i) => (
                    <Badge key={i} variant={t.is_required ? 'default' : 'outline'} className="max-w-full whitespace-normal h-auto" title={t.purpose ?? undefined}>
                      {t.tool_name}
                    </Badge>
                  ))}
                </div>
              </div>
            )}
            {snapshot.common_mistakes?.length > 0 && (
              <div>
                <p className="font-medium text-xs uppercase text-muted-foreground mb-1">
                  Common mistakes
                </p>
                <ul className="space-y-1">
                  {snapshot.common_mistakes.map((m, i) => (
                    <li key={i}>
                      <span className="font-medium">{m.mistake}</span>
                      {m.fix && <span className="text-muted-foreground"> — fix: {m.fix}</span>}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {snapshot.metrics?.length > 0 && (
              <div>
                <p className="font-medium text-xs uppercase text-muted-foreground mb-1">
                  Claimed metrics
                </p>
                <ul className="space-y-1">
                  {snapshot.metrics.map((m, i) => (
                    <li key={i}>
                      {m.metric_name}: <span className="font-medium">{m.value}</span>
                      {m.verified && (
                        <Badge variant="secondary" className="ml-1 text-[10px]">verified</Badge>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Curator notes */}
      <Card>
        <CardHeader>
          <CardTitle className="text-sm">Curator notes</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          <Textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Notes about this process's reusability, caveats, and validation history..."
            rows={4}
          />
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              disabled={saving || notes === (item.curatorNotes ?? '')}
              onClick={() => patch({ curator_notes: notes || null })}
            >
              {saving ? 'Saving...' : 'Save notes'}
            </Button>
            {savedAt && !saving && (
              <span className="text-xs text-muted-foreground">Saved</span>
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
