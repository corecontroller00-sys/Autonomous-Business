'use client';

import { use, useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

// ── Types mirroring lib/workflow-designer/types.ts ──────────────────────────

type TriggerType = 'webhook' | 'schedule' | 'manual';
type StepMode = 'automate' | 'human_gate' | 'skip';
type ErrorPolicy = 'stop' | 'continue_and_flag';

interface SpecStep {
  stepNumber: number;
  title: string;
  instruction: string;
  mode: StepMode;
  toolHint?: string;
  credentialKey?: string;
  notes?: string;
}

interface SpecInput {
  name: string;
  description: string;
  example?: string;
}

interface SpecOutput {
  name: string;
  description: string;
}

interface WorkflowSpec {
  name: string;
  description: string;
  trigger: { type: TriggerType; config?: { path?: string; cron?: string } };
  inputs: SpecInput[];
  steps: SpecStep[];
  outputs: SpecOutput[];
  errorPolicy: ErrorPolicy;
  reusable: boolean;
}

interface ArtifactRow {
  id: string;
  version: number;
  createdAt: string;
  validation: { valid: boolean; issues: string[] } | null;
  n8nWorkflowId: string | null;
  importedAt: string | null;
  nodeCount: number;
  workflowJson: Record<string, unknown>;
}

const MODE_OPTIONS: { value: StepMode; label: string }[] = [
  { value: 'automate', label: 'Automate' },
  { value: 'human_gate', label: 'Human gate' },
  { value: 'skip', label: 'Skip' },
];

function ValidationBadge({ validation }: { validation: ArtifactRow['validation'] }) {
  if (!validation) return <Badge variant="outline">not validated</Badge>;
  if (validation.valid) {
    return <Badge className="bg-emerald-600 text-white">valid</Badge>;
  }
  return (
    <Badge variant="destructive">
      {validation.issues.length} issue{validation.issues.length !== 1 ? 's' : ''}
    </Badge>
  );
}

export default function WorkflowDesignerPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);

  const [spec, setSpec] = useState<WorkflowSpec | null>(null);
  const [specId, setSpecId] = useState<string | null>(null);
  const [processName, setProcessName] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [prompt, setPrompt] = useState('');
  const [showPrompt, setShowPrompt] = useState(false);

  const [artifacts, setArtifacts] = useState<ArtifactRow[]>([]);
  const [generating, setGenerating] = useState(false);
  const [importingId, setImportingId] = useState<string | null>(null);
  const [expandedArtifact, setExpandedArtifact] = useState<string | null>(null);
  const baselineVersion = useRef(0);

  // ── Loaders ────────────────────────────────────────────────────────────

  const fetchPrompt = useCallback(async () => {
    const res = await fetch(`/api/library/${id}/workflow-spec/prompt`);
    if (res.ok) {
      const data = await res.json();
      setPrompt(data.prompt ?? '');
    }
  }, [id]);

  const fetchArtifacts = useCallback(
    async (sid: string): Promise<ArtifactRow[]> => {
      const res = await fetch(`/api/workflow-specs/${sid}/artifacts`);
      if (!res.ok) return [];
      const data = await res.json();
      const rows: ArtifactRow[] = data.data ?? [];
      setArtifacts(rows);
      return rows;
    },
    [],
  );

  useEffect(() => {
    (async () => {
      try {
        const res = await fetch(`/api/library/${id}/workflow-spec`);
        if (!res.ok) return;
        const data = await res.json();
        setSpec(data.spec);
        setSpecId(data.specId);
        setProcessName(data.processName ?? '');
        if (data.specId) await fetchArtifacts(data.specId);
        await fetchPrompt();
      } finally {
        setLoading(false);
      }
    })();
  }, [id, fetchArtifacts, fetchPrompt]);

  // ── Poll artifacts while a generation is running ───────────────────────

  useEffect(() => {
    if (!generating || !specId) return;
    const started = Date.now();
    const interval = setInterval(async () => {
      const rows = await fetchArtifacts(specId);
      const maxVersion = rows.reduce((m, r) => Math.max(m, r.version), 0);
      if (maxVersion > baselineVersion.current) {
        setGenerating(false);
      } else if (Date.now() - started > 12 * 60_000) {
        setGenerating(false);
        setError('Generation timed out after 12 minutes — check n8n executions.');
      }
    }, 10_000);
    return () => clearInterval(interval);
  }, [generating, specId, fetchArtifacts]);

  // ── Mutators ───────────────────────────────────────────────────────────

  function update(patch: Partial<WorkflowSpec>) {
    setSpec((s) => (s ? { ...s, ...patch } : s));
  }

  function updateStep(index: number, patch: Partial<SpecStep>) {
    setSpec((s) =>
      s
        ? {
            ...s,
            steps: s.steps.map((st, i) => (i === index ? { ...st, ...patch } : st)),
          }
        : s,
    );
  }

  function removeStep(index: number) {
    setSpec((s) =>
      s
        ? {
            ...s,
            steps: s.steps
              .filter((_, i) => i !== index)
              .map((st, i) => ({ ...st, stepNumber: i + 1 })),
          }
        : s,
    );
  }

  function addStep() {
    setSpec((s) =>
      s
        ? {
            ...s,
            steps: [
              ...s.steps,
              {
                stepNumber: s.steps.length + 1,
                title: 'New step',
                instruction: '',
                mode: 'automate' as const,
              },
            ],
          }
        : s,
    );
  }

  async function save(): Promise<boolean> {
    if (!spec) return false;
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/library/${id}/workflow-spec`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(spec),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        setError(data?.error?.message ?? `Save failed (${res.status})`);
        return false;
      }
      const data = await res.json();
      setSpecId(data.specId);
      setSavedAt(Date.now());
      await fetchPrompt();
      return true;
    } finally {
      setSaving(false);
    }
  }

  async function generate() {
    if (!spec) return;
    setError(null);
    const res = await fetch(`/api/library/${id}/workflow-spec/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ spec }),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => null);
      setError(data?.error?.message ?? `Generate failed (${res.status})`);
      return;
    }
    const data = await res.json();
    setSpecId(data.specId);
    baselineVersion.current = artifacts.reduce((m, r) => Math.max(m, r.version), 0);
    setGenerating(true);
    await fetchPrompt();
  }

  async function importArtifact(artifactId: string) {
    setImportingId(artifactId);
    setError(null);
    try {
      const res = await fetch(`/api/workflow-artifacts/${artifactId}/import`, {
        method: 'POST',
      });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        setError(data?.error?.message ?? `Import failed (${res.status})`);
        return;
      }
      if (specId) await fetchArtifacts(specId);
    } finally {
      setImportingId(null);
    }
  }

  // ── Render ─────────────────────────────────────────────────────────────

  if (loading) {
    return <div className="text-sm text-muted-foreground py-8 text-center">Loading...</div>;
  }
  if (!spec) {
    return (
      <div className="text-sm text-muted-foreground py-8 text-center">
        Library process not found.{' '}
        <Link href="/library" className="underline">Back to library</Link>
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <Link href={`/library/${id}`} className="text-xs text-muted-foreground hover:underline">
          &larr; Back to {processName || 'library process'}
        </Link>
        <div className="flex flex-wrap items-start justify-between gap-2 mt-2">
          <div>
            <h1 className="text-xl font-semibold">Workflow Process Designer</h1>
            <p className="text-sm text-muted-foreground mt-1">
              Design the prompt that generates an n8n workflow from this library
              process. Generated workflows are imported inactive — nothing runs
              until you activate it in n8n.
            </p>
          </div>
        </div>
      </div>

      {error && (
        <div className="text-sm text-red-600 border border-red-200 bg-red-50 rounded-md px-3 py-2">
          {error}
        </div>
      )}

      {/* ── Spec editor ── */}
      <Card>
        <CardHeader>
          <CardTitle className="text-sm">Workflow spec</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5 sm:col-span-2">
              <Label className="text-xs">Name</Label>
              <Input
                value={spec.name}
                onChange={(e) => update({ name: e.target.value })}
              />
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label className="text-xs">Description</Label>
              <Textarea
                rows={2}
                value={spec.description}
                onChange={(e) => update({ description: e.target.value })}
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Trigger</Label>
              <Select
                value={spec.trigger.type}
                onValueChange={(v) =>
                  update({ trigger: { ...spec.trigger, type: v as TriggerType } })
                }
              >
                <SelectTrigger size="sm" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="manual">Manual</SelectItem>
                  <SelectItem value="webhook">Webhook</SelectItem>
                  <SelectItem value="schedule">Schedule</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Workflow kind</Label>
              <Select
                value={spec.reusable ? 'reusable' : 'standalone'}
                onValueChange={(v) => update({ reusable: v === 'reusable' })}
              >
                <SelectTrigger size="sm" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="standalone">Standalone workflow</SelectItem>
                  <SelectItem value="reusable">
                    Reusable sub-workflow (Execute Workflow Trigger)
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>
            {spec.trigger.type === 'webhook' && !spec.reusable && (
              <div className="space-y-1.5">
                <Label className="text-xs">Webhook path</Label>
                <Input
                  value={spec.trigger.config?.path ?? ''}
                  placeholder="my-workflow-path"
                  onChange={(e) =>
                    update({
                      trigger: {
                        ...spec.trigger,
                        config: { ...spec.trigger.config, path: e.target.value },
                      },
                    })
                  }
                />
              </div>
            )}
            {spec.trigger.type === 'schedule' && !spec.reusable && (
              <div className="space-y-1.5">
                <Label className="text-xs">Cron expression</Label>
                <Input
                  value={spec.trigger.config?.cron ?? ''}
                  placeholder="0 9 * * 1"
                  onChange={(e) =>
                    update({
                      trigger: {
                        ...spec.trigger,
                        config: { ...spec.trigger.config, cron: e.target.value },
                      },
                    })
                  }
                />
              </div>
            )}
            <div className="space-y-1.5">
              <Label className="text-xs">Error policy</Label>
              <Select
                value={spec.errorPolicy}
                onValueChange={(v) => update({ errorPolicy: v as ErrorPolicy })}
              >
                <SelectTrigger size="sm" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="stop">Stop on error</SelectItem>
                  <SelectItem value="continue_and_flag">Continue and flag</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* ── Steps ── */}
      <Card>
        <CardHeader>
          <CardTitle className="text-sm">Steps ({spec.steps.length})</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {spec.steps.map((step, i) => (
            <div key={i} className="border rounded-md p-3 space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-medium text-muted-foreground shrink-0">
                  #{step.stepNumber}
                </span>
                <Input
                  className="flex-1 min-w-[200px]"
                  value={step.title}
                  onChange={(e) => updateStep(i, { title: e.target.value })}
                />
                <Select
                  value={step.mode}
                  onValueChange={(v) => updateStep(i, { mode: v as StepMode })}
                >
                  <SelectTrigger size="sm" className="w-[130px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {MODE_OPTIONS.map((o) => (
                      <SelectItem key={o.value} value={o.value}>
                        {o.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-8 text-xs text-red-600"
                  onClick={() => removeStep(i)}
                >
                  Remove
                </Button>
              </div>
              <Textarea
                rows={3}
                value={step.instruction}
                onChange={(e) => updateStep(i, { instruction: e.target.value })}
                placeholder="What this step does..."
                className={step.mode === 'skip' ? 'opacity-50' : ''}
              />
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <Input
                  value={step.toolHint ?? ''}
                  placeholder="Tool hint (e.g. App Radar)"
                  onChange={(e) =>
                    updateStep(i, { toolHint: e.target.value || undefined })
                  }
                />
                <Input
                  value={step.credentialKey ?? ''}
                  placeholder="Credential key (e.g. APP_RADAR_API_KEY)"
                  onChange={(e) =>
                    updateStep(i, { credentialKey: e.target.value || undefined })
                  }
                />
                <Input
                  value={step.notes ?? ''}
                  placeholder="Notes for the generator"
                  onChange={(e) =>
                    updateStep(i, { notes: e.target.value || undefined })
                  }
                />
              </div>
            </div>
          ))}
          <Button variant="outline" size="sm" onClick={addStep}>
            Add step
          </Button>
        </CardContent>
      </Card>

      {/* ── Inputs / Outputs ── */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">Inputs</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {spec.inputs.map((input, i) => (
              <div key={i} className="flex flex-wrap items-start gap-2">
                <Input
                  className="w-[38%] min-w-[120px]"
                  value={input.name}
                  placeholder="name"
                  onChange={(e) =>
                    update({
                      inputs: spec.inputs.map((inp, j) =>
                        j === i ? { ...inp, name: e.target.value } : inp,
                      ),
                    })
                  }
                />
                <Input
                  className="flex-1 min-w-[140px]"
                  value={input.description}
                  placeholder="description"
                  onChange={(e) =>
                    update({
                      inputs: spec.inputs.map((inp, j) =>
                        j === i ? { ...inp, description: e.target.value } : inp,
                      ),
                    })
                  }
                />
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-8 text-xs text-red-600 shrink-0"
                  onClick={() =>
                    update({ inputs: spec.inputs.filter((_, j) => j !== i) })
                  }
                >
                  ✕
                </Button>
              </div>
            ))}
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                update({ inputs: [...spec.inputs, { name: '', description: '' }] })
              }
            >
              Add input
            </Button>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">Outputs</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {spec.outputs.map((output, i) => (
              <div key={i} className="flex flex-wrap items-start gap-2">
                <Input
                  className="w-[38%] min-w-[120px]"
                  value={output.name}
                  placeholder="name"
                  onChange={(e) =>
                    update({
                      outputs: spec.outputs.map((o, j) =>
                        j === i ? { ...o, name: e.target.value } : o,
                      ),
                    })
                  }
                />
                <Input
                  className="flex-1 min-w-[140px]"
                  value={output.description}
                  placeholder="description"
                  onChange={(e) =>
                    update({
                      outputs: spec.outputs.map((o, j) =>
                        j === i ? { ...o, description: e.target.value } : o,
                      ),
                    })
                  }
                />
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-8 text-xs text-red-600 shrink-0"
                  onClick={() =>
                    update({ outputs: spec.outputs.filter((_, j) => j !== i) })
                  }
                >
                  ✕
                </Button>
              </div>
            ))}
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                update({ outputs: [...spec.outputs, { name: '', description: '' }] })
              }
            >
              Add output
            </Button>
          </CardContent>
        </Card>
      </div>

      {/* ── Actions ── */}
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" disabled={saving} onClick={save}>
          {saving ? 'Saving...' : 'Save spec'}
        </Button>
        <Button
          size="sm"
          variant="secondary"
          disabled={generating}
          onClick={generate}
        >
          {generating ? 'Generating...' : 'Generate workflow'}
        </Button>
        {savedAt && !saving && (
          <span className="text-xs text-muted-foreground">Saved</span>
        )}
        {generating && (
          <span className="text-xs text-muted-foreground">
            Generation running (~2 min) — polling for the result...
          </span>
        )}
      </div>

      {/* ── Prompt preview ── */}
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between gap-2">
            <CardTitle className="text-sm">Prompt preview</CardTitle>
            <Button
              variant="ghost"
              size="sm"
              className="h-7 text-xs"
              onClick={() => setShowPrompt((v) => !v)}
            >
              {showPrompt ? 'Collapse' : 'Expand'}
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            The exact prompt sent to Claude — recompiled from the saved spec on
            every save.
          </p>
        </CardHeader>
        {showPrompt && (
          <CardContent>
            <pre className="text-xs bg-muted rounded-md p-3 overflow-x-auto whitespace-pre-wrap max-h-[480px] overflow-y-auto">
              {prompt || 'No prompt compiled yet.'}
            </pre>
          </CardContent>
        )}
      </Card>

      {/* ── Artifacts ── */}
      <Card>
        <CardHeader>
          <CardTitle className="text-sm">
            Generated workflows ({artifacts.length})
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {artifacts.length === 0 && (
            <p className="text-sm text-muted-foreground">
              No generated workflows yet. Save the spec and click Generate
              workflow.
            </p>
          )}
          {artifacts.map((artifact) => (
            <div key={artifact.id} className="border rounded-md p-3 space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-medium">v{artifact.version}</span>
                <ValidationBadge validation={artifact.validation} />
                <span className="text-xs text-muted-foreground">
                  {artifact.nodeCount} nodes &middot;{' '}
                  {new Date(artifact.createdAt).toLocaleString()}
                </span>
                <div className="flex flex-wrap items-center gap-2 ml-auto">
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-7 text-xs"
                    onClick={() =>
                      setExpandedArtifact(
                        expandedArtifact === artifact.id ? null : artifact.id,
                      )
                    }
                  >
                    {expandedArtifact === artifact.id ? 'Hide JSON' : 'View JSON'}
                  </Button>
                  <Button asChild variant="ghost" size="sm" className="h-7 text-xs">
                    <a
                      href={`data:application/json;charset=utf-8,${encodeURIComponent(
                        JSON.stringify(artifact.workflowJson, null, 2),
                      )}`}
                      download={`workflow-v${artifact.version}.json`}
                    >
                      Download
                    </a>
                  </Button>
                  {artifact.n8nWorkflowId ? (
                    <a
                      href={`http://localhost:5678/workflow/${artifact.n8nWorkflowId}`}
                      target="_blank"
                      rel="noreferrer"
                      className="text-xs underline text-muted-foreground hover:text-foreground"
                    >
                      Imported: {artifact.n8nWorkflowId}
                    </a>
                  ) : (
                    <Button
                      size="sm"
                      className="h-7 text-xs"
                      disabled={
                        !artifact.validation?.valid || importingId === artifact.id
                      }
                      onClick={() => importArtifact(artifact.id)}
                    >
                      {importingId === artifact.id
                        ? 'Importing...'
                        : 'Import to n8n (inactive)'}
                    </Button>
                  )}
                </div>
              </div>
              {artifact.validation && !artifact.validation.valid && (
                <ul className="text-xs text-red-600 list-disc list-inside">
                  {artifact.validation.issues.map((issue, i) => (
                    <li key={i}>{issue}</li>
                  ))}
                </ul>
              )}
              {expandedArtifact === artifact.id && (
                <pre className="text-xs bg-muted rounded-md p-3 overflow-x-auto max-h-[400px] overflow-y-auto">
                  {JSON.stringify(artifact.workflowJson, null, 2)}
                </pre>
              )}
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
