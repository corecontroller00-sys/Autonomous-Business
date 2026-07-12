'use client';

import { useEffect, useState, useCallback } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';

type AutonomyLevel = 'manual' | 'semi' | 'full';

interface PolicyResponse {
  policy: {
    autonomy_level: AutonomyLevel;
    max_auto_iteration_cost_usd: number;
    min_budget_remaining_usd: number;
    max_auto_approvals_per_day: number;
  };
}

interface SchedulerStatus {
  paused: boolean;
  lastTickAt: string | null;
  heartbeatStale: boolean;
}

const LEVEL_DESCRIPTIONS: Record<AutonomyLevel, { title: string; bullets: string[] }> = {
  manual: {
    title: 'Manual',
    bullets: [
      'The autopilot approves nothing — every gate waits for you.',
      'Monitoring cadence still runs; results simply queue for your review.',
    ],
  },
  semi: {
    title: 'Semi-autonomous',
    bullets: [
      'Auto-approves "tweak" iteration continuations within the cost caps.',
      'Auto-approves playbook and revision RE-approvals from iteration 2 onward (first cycle is always yours).',
      'Never approves pivots, budget increases, abandon/success confirmations, budget authorizations, or threshold extensions.',
    ],
  },
  full: {
    title: 'Fully autonomous',
    bullets: [
      'Everything in semi, plus auto-approves "pivot" iteration continuations within the cost caps.',
      'Still never approves abandon/success confirmations, budget authorizations, threshold extensions, budget-cap increases, or a first-cycle playbook.',
    ],
  },
};

export default function AutomationSettingsPage() {
  const [level, setLevel] = useState<AutonomyLevel>('manual');
  const [maxCost, setMaxCost] = useState('50');
  const [minRemaining, setMinRemaining] = useState('25');
  const [maxPerDay, setMaxPerDay] = useState('10');
  const [status, setStatus] = useState<SchedulerStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const fetchStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/scheduler/status');
      if (res.ok) setStatus(await res.json());
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    async function load() {
      try {
        const res = await fetch('/api/autonomy');
        if (res.ok) {
          const data: PolicyResponse = await res.json();
          setLevel(data.policy.autonomy_level);
          setMaxCost(String(data.policy.max_auto_iteration_cost_usd));
          setMinRemaining(String(data.policy.min_budget_remaining_usd));
          setMaxPerDay(String(data.policy.max_auto_approvals_per_day));
        }
      } finally {
        setLoading(false);
      }
    }
    load();
    fetchStatus();
    const interval = setInterval(fetchStatus, 15000);
    return () => clearInterval(interval);
  }, [fetchStatus]);

  async function save() {
    setSaving(true);
    setMessage(null);
    try {
      const res = await fetch('/api/autonomy', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          autonomy_level: level,
          max_auto_iteration_cost_usd: Number(maxCost),
          min_budget_remaining_usd: Number(minRemaining),
          max_auto_approvals_per_day: Number(maxPerDay),
        }),
      });
      if (res.ok) {
        setMessage('Saved.');
      } else {
        const err = await res.json().catch(() => null);
        setMessage(err?.error?.message ?? 'Save failed.');
      }
    } catch {
      setMessage('Save failed.');
    } finally {
      setSaving(false);
    }
  }

  async function toggleKillSwitch() {
    if (!status) return;
    const endpoint = status.paused ? '/api/scheduler/resume' : '/api/scheduler/pause';
    await fetch(endpoint, { method: 'POST' });
    await fetchStatus();
  }

  if (loading) {
    return <div className="text-sm text-muted-foreground py-8 text-center">Loading...</div>;
  }

  return (
    <div className="space-y-6 max-w-3xl">
      <div>
        <h1 className="text-xl font-semibold">Automation Settings</h1>
        <p className="text-sm text-muted-foreground">
          Control how much the autopilot may do without you.
        </p>
      </div>

      {/* Kill switch */}
      <Card className={status?.paused ? 'border-red-300 bg-red-50' : ''}>
        <CardHeader>
          <CardTitle>Kill Switch</CardTitle>
          <CardDescription>
            Pauses the autopilot, monitoring cadence, and experiments. Housekeeping keeps
            running.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <Button
            onClick={toggleKillSwitch}
            className={
              status?.paused
                ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                : 'bg-red-600 hover:bg-red-700 text-white'
            }
            size="lg"
          >
            {status?.paused ? 'Resume automation' : 'PAUSE ALL AUTOMATION'}
          </Button>
          {status?.paused && (
            <p className="text-sm font-medium text-red-700">
              Automation is currently PAUSED. No gates will be auto-approved and no
              scheduled monitoring will run.
            </p>
          )}
          <p className="text-xs text-muted-foreground">
            Heartbeat: last tick{' '}
            {status?.lastTickAt ? new Date(status.lastTickAt).toLocaleString() : 'never'}
            {status?.heartbeatStale && (
              <span className="ml-2 font-medium text-amber-600">
                Warning: heartbeat is stale — the scheduler may not be running.
              </span>
            )}
          </p>
        </CardContent>
      </Card>

      {/* Autonomy level */}
      <Card>
        <CardHeader>
          <CardTitle>Global Autonomy Level</CardTitle>
          <CardDescription>
            Applies to every submission unless it has a per-submission override.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {(Object.keys(LEVEL_DESCRIPTIONS) as AutonomyLevel[]).map((l) => (
            <label
              key={l}
              className={`flex cursor-pointer gap-3 rounded-md border p-3 ${
                level === l ? 'border-primary bg-muted/50' : 'border-border'
              }`}
            >
              <input
                type="radio"
                name="autonomy-level"
                value={l}
                checked={level === l}
                onChange={() => setLevel(l)}
                className="mt-1"
              />
              <div>
                <div className="text-sm font-medium">{LEVEL_DESCRIPTIONS[l].title}</div>
                <ul className="mt-1 list-disc pl-4 text-xs text-muted-foreground space-y-0.5">
                  {LEVEL_DESCRIPTIONS[l].bullets.map((b) => (
                    <li key={b}>{b}</li>
                  ))}
                </ul>
              </div>
            </label>
          ))}
        </CardContent>
      </Card>

      {/* Thresholds */}
      <Card>
        <CardHeader>
          <CardTitle>Auto-approval Thresholds</CardTitle>
          <CardDescription>
            Hard limits the autopilot never crosses, at any autonomy level.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-3">
          <div className="space-y-1.5">
            <Label htmlFor="max-cost">Max auto iteration cost (USD)</Label>
            <Input
              id="max-cost"
              type="number"
              min="0"
              value={maxCost}
              onChange={(e) => setMaxCost(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="min-remaining">Min budget remaining (USD)</Label>
            <Input
              id="min-remaining"
              type="number"
              min="0"
              value={minRemaining}
              onChange={(e) => setMinRemaining(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="max-per-day">Max auto-approvals per day</Label>
            <Input
              id="max-per-day"
              type="number"
              min="0"
              step="1"
              value={maxPerDay}
              onChange={(e) => setMaxPerDay(e.target.value)}
            />
          </div>
        </CardContent>
      </Card>

      <div className="flex items-center gap-3">
        <Button onClick={save} disabled={saving}>
          {saving ? 'Saving...' : 'Save settings'}
        </Button>
        {message && <span className="text-sm text-muted-foreground">{message}</span>}
      </div>
    </div>
  );
}
