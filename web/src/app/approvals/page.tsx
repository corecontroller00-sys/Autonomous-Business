'use client';

import { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

// ─── Types ────────────────────────────────────────────────────────────────────

type GateType =
  | 'playbook_approval'
  | 'revision_approval'
  | 'budget_authorization'
  | 'iteration_continuation'
  | 'abandon_confirmation'
  | 'threshold_extension';

interface ApprovalGate {
  id: string;
  submissionId: string;
  gateType: GateType;
  payload: Record<string, unknown>;
  status: string;
  expiresAt: string;
  createdAt: string;
  submissionUrl: string | null;
  sourceTitle: string | null;
  sourceChannel: string | null;
}

// ─── Constants ────────────────────────────────────────────────────────────────

const GATE_TYPE_LABELS: Record<GateType, string> = {
  playbook_approval: 'Playbook Approval',
  revision_approval: 'Revision Approval',
  budget_authorization: 'Budget Authorization',
  iteration_continuation: 'Iteration Continuation',
  abandon_confirmation: 'Abandon Confirmation',
  threshold_extension: 'Threshold Extension',
};

const GATE_TYPE_COLORS: Record<GateType, string> = {
  playbook_approval: 'bg-blue-100 text-blue-700 border-blue-200',
  revision_approval: 'bg-cyan-100 text-cyan-700 border-cyan-200',
  budget_authorization: 'bg-amber-100 text-amber-700 border-amber-200',
  iteration_continuation: 'bg-purple-100 text-purple-700 border-purple-200',
  abandon_confirmation: 'bg-red-100 text-red-700 border-red-200',
  threshold_extension: 'bg-orange-100 text-orange-700 border-orange-200',
};

const GATE_TYPE_ACCENT: Record<GateType, string> = {
  playbook_approval: 'border-l-blue-400',
  revision_approval: 'border-l-cyan-400',
  budget_authorization: 'border-l-amber-400',
  iteration_continuation: 'border-l-purple-400',
  abandon_confirmation: 'border-l-red-400',
  threshold_extension: 'border-l-orange-400',
};

// ─── Helpers ──────────────────────────────────────────────────────────────────

function formatDate(iso: string): string {
  return new Date(iso).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function useCountdown(expiresAt: string): string {
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(interval);
  }, []);

  const diff = new Date(expiresAt).getTime() - now;
  if (diff <= 0) return 'Expired';

  const hours = Math.floor(diff / 3600000);
  const minutes = Math.floor((diff % 3600000) / 60000);
  const seconds = Math.floor((diff % 60000) / 1000);

  if (hours > 0) return `${hours}h ${minutes}m ${seconds}s`;
  if (minutes > 0) return `${minutes}m ${seconds}s`;
  return `${seconds}s`;
}

function CountdownTimer({ expiresAt }: { expiresAt: string }) {
  const remaining = useCountdown(expiresAt);
  const diff = new Date(expiresAt).getTime() - Date.now();
  const isUrgent = diff > 0 && diff < 3600000; // < 1 hour
  const isExpired = diff <= 0;

  return (
    <span
      className={`font-mono text-xs ${
        isExpired
          ? 'text-red-600 font-semibold'
          : isUrgent
          ? 'text-amber-600 font-semibold'
          : 'text-muted-foreground'
      }`}
    >
      {remaining}
    </span>
  );
}

function PayloadDetails({ payload }: { payload: Record<string, unknown> }) {
  const entries = Object.entries(payload).filter(
    ([, v]) => v != null && v !== '',
  );
  if (entries.length === 0) return null;

  return (
    <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1.5 text-xs">
      {entries.map(([key, value]) => (
        <div key={key}>
          <dt className="text-muted-foreground capitalize">
            {key.replace(/_/g, ' ')}
          </dt>
          <dd className="font-medium mt-0.5 break-words">
            {typeof value === 'object' ? JSON.stringify(value) : String(value)}
          </dd>
        </div>
      ))}
    </dl>
  );
}

// ─── Gate Card ────────────────────────────────────────────────────────────────

function GateCard({
  gate,
  onRespond,
  responding,
}: {
  gate: ApprovalGate;
  onRespond: (id: string, action: 'approve' | 'reject') => void;
  responding: string | null;
}) {
  const isExpired = new Date(gate.expiresAt).getTime() <= Date.now();
  const isBusy = responding === gate.id;

  return (
    <Card className={`border-l-4 ${GATE_TYPE_ACCENT[gate.gateType]}`}>
      <CardHeader className="pb-2">
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2 flex-wrap">
              <Badge
                variant="outline"
                className={`text-xs ${GATE_TYPE_COLORS[gate.gateType]}`}
              >
                {GATE_TYPE_LABELS[gate.gateType]}
              </Badge>
              <CountdownTimer expiresAt={gate.expiresAt} />
            </div>
            <CardTitle className="text-sm font-medium">
              <Link
                href={`/submissions/${gate.submissionId}`}
                className="hover:underline text-blue-600"
              >
                {gate.sourceTitle || `Submission ${gate.submissionId.slice(0, 8)}...`}
              </Link>
              {gate.sourceChannel && (
                <span className="text-xs text-muted-foreground font-normal ml-1.5">
                  by {gate.sourceChannel}
                </span>
              )}
            </CardTitle>
          </div>
          <span className="text-xs text-muted-foreground whitespace-nowrap">
            {formatDate(gate.createdAt)}
          </span>
        </div>
      </CardHeader>
      <CardContent className="pt-0 space-y-3">
        <PayloadDetails payload={gate.payload} />

        <div className="flex gap-2 pt-1">
          <Button
            size="sm"
            onClick={() => onRespond(gate.id, 'approve')}
            disabled={isBusy || isExpired}
          >
            {isBusy ? 'Responding...' : 'Approve'}
          </Button>
          <Button
            size="sm"
            variant="destructive"
            onClick={() => onRespond(gate.id, 'reject')}
            disabled={isBusy || isExpired}
          >
            {isBusy ? 'Responding...' : 'Reject'}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

// ─── Main Page ────────────────────────────────────────────────────────────────

export default function ApprovalsPage() {
  const [gates, setGates] = useState<ApprovalGate[]>([]);
  const [loading, setLoading] = useState(true);
  const [responding, setResponding] = useState<string | null>(null);

  const fetchGates = useCallback(async () => {
    try {
      const res = await fetch('/api/approval-gates');
      if (!res.ok) return;
      const data = await res.json();
      setGates(data.gates ?? []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchGates();
    const interval = setInterval(fetchGates, 10000);
    return () => clearInterval(interval);
  }, [fetchGates]);

  async function handleRespond(id: string, action: 'approve' | 'reject') {
    setResponding(id);
    try {
      const res = await fetch(`/api/approval-gates/${id}/respond`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action }),
      });
      if (res.ok) {
        // Remove responded gate from list
        setGates((prev) => prev.filter((g) => g.id !== id));
      }
    } finally {
      setResponding(null);
    }
  }

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold">Pending Approvals</h1>
        <p className="text-sm text-muted-foreground">
          {gates.length} gate{gates.length !== 1 ? 's' : ''} awaiting response
        </p>
      </div>

      {loading ? (
        <div className="text-sm text-muted-foreground py-8 text-center">
          Loading...
        </div>
      ) : gates.length === 0 ? (
        <div className="text-sm text-muted-foreground py-16 text-center border rounded-md border-dashed">
          No pending approval gates. All clear.
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4">
          {gates.map((gate) => (
            <GateCard
              key={gate.id}
              gate={gate}
              onRespond={handleRespond}
              responding={responding}
            />
          ))}
        </div>
      )}
    </div>
  );
}
