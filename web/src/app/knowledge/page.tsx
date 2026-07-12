'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { ChevronDown, ChevronRight, Pencil, Plus, Trash2 } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';

// ---------------------------------------------------------------------------
// Types matching /api/knowledge/sidebar and /api/knowledge/items
// ---------------------------------------------------------------------------

type LibraryStatus = 'candidate' | 'validated' | 'proven' | 'archived';

interface SidebarData {
  functions: { id: string; label: string; count: number }[];
  maturity: Record<LibraryStatus, number>;
  hasWorkflowCount: number;
  collections: { id: string; name: string; count: number }[];
}

interface ProcessRow {
  id: string;
  name: string;
  businessFunction: string;
  functionLabel: string | null;
  status: LibraryStatus;
  depthScore: string;
  timesApplied: number;
  timesSucceeded: number;
  updatedAt: string;
  sourceSubmissionId: string;
}

interface WorkflowRow {
  libraryProcessId: string;
  specId: string;
  artifactId: string;
  name: string;
  latestVersion: number;
  valid: boolean | null;
  n8nWorkflowId: string | null;
  generatedAt: string;
}

interface SourceRow {
  submissionId: string;
  title: string | null;
  channelName: string | null;
  processCount: number;
  processIds: string[];
}

interface ItemsData {
  processes: ProcessRow[];
  workflows: WorkflowRow[];
  sources: SourceRow[];
}

type Selection =
  | { type: 'all' }
  | { type: 'function'; id: string; label: string }
  | { type: 'maturity'; status: LibraryStatus }
  | { type: 'smart'; id: 'has_workflow' }
  | { type: 'collection'; id: string; name: string }
  | { type: 'search'; q: string };

const MATURITY_LABELS: { status: LibraryStatus; label: string }[] = [
  { status: 'candidate', label: 'Candidate' },
  { status: 'validated', label: 'Validated' },
  { status: 'proven', label: 'Proven' },
  { status: 'archived', label: 'Archived' },
];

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

function CountChip({ count }: { count: number }) {
  return (
    <span className="ml-auto shrink-0 rounded-full bg-muted px-2 py-0.5 text-[10px] font-medium text-muted-foreground tabular-nums">
      {count}
    </span>
  );
}

function RailRow({
  label,
  count,
  active,
  onClick,
}: {
  label: string;
  count?: number;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex w-full items-center gap-2 rounded-r px-2 py-1.5 text-left text-xs border-l-2 transition-colors ${
        active
          ? 'border-orange-500 bg-accent font-medium text-foreground'
          : 'border-transparent text-muted-foreground hover:bg-accent/50 hover:text-foreground'
      }`}
    >
      <span className="truncate">{label}</span>
      {count !== undefined && <CountChip count={count} />}
    </button>
  );
}

function RailSection({
  title,
  action,
  children,
}: {
  title: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div>
      <div className="flex items-center justify-between px-2 pb-1">
        <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
          {title}
        </span>
        {action}
      </div>
      <div className="space-y-0.5">{children}</div>
    </div>
  );
}

function SectionShell({
  title,
  count,
  collapsed,
  onToggle,
  children,
}: {
  title: string;
  count: number;
  collapsed: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="rounded-lg border bg-card">
      <button
        type="button"
        onClick={onToggle}
        className="flex w-full items-center gap-2 px-3 py-2.5 text-left"
      >
        {collapsed ? (
          <ChevronRight className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
        ) : (
          <ChevronDown className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
        )}
        <span className="text-sm font-medium">{title}</span>
        <CountChip count={count} />
      </button>
      {!collapsed && <div className="border-t">{children}</div>}
    </div>
  );
}

function EmptyRow({ message }: { message: string }) {
  return <div className="px-3 py-6 text-center text-xs text-muted-foreground">{message}</div>;
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

export default function KnowledgePage() {
  const [sidebar, setSidebar] = useState<SidebarData | null>(null);
  const [items, setItems] = useState<ItemsData>({ processes: [], workflows: [], sources: [] });
  const [loading, setLoading] = useState(true);
  const [selection, setSelection] = useState<Selection>({ type: 'all' });
  const [search, setSearch] = useState('');
  const [collapsed, setCollapsed] = useState({ processes: false, workflows: false, sources: false });
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);

  // Collections management state
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState('');
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [busy, setBusy] = useState(false);

  const fetchSidebar = useCallback(async () => {
    const res = await fetch('/api/knowledge/sidebar');
    if (res.ok) setSidebar(await res.json());
  }, []);

  const fetchItems = useCallback(async () => {
    const params = new URLSearchParams();
    if (selection.type === 'function') params.set('function', selection.id);
    else if (selection.type === 'maturity') params.set('maturity', selection.status);
    else if (selection.type === 'smart') params.set('smart', selection.id);
    else if (selection.type === 'collection') params.set('collection', selection.id);
    else if (selection.type === 'search') params.set('q', selection.q);
    setLoading(true);
    try {
      const res = await fetch(`/api/knowledge/items?${params}`);
      if (res.ok) setItems(await res.json());
    } finally {
      setLoading(false);
    }
  }, [selection]);

  useEffect(() => {
    fetchSidebar();
  }, [fetchSidebar]);

  useEffect(() => {
    fetchItems();
    setChecked(new Set());
  }, [fetchItems]);

  // Debounced search — a non-empty search becomes the active selection
  useEffect(() => {
    const timeout = setTimeout(() => {
      const q = search.trim();
      if (q) setSelection({ type: 'search', q });
      else setSelection((prev) => (prev.type === 'search' ? { type: 'all' } : prev));
    }, 300);
    return () => clearTimeout(timeout);
  }, [search]);

  const select = (sel: Selection) => {
    setSearch('');
    setSelection(sel);
  };

  const selectionLabel = useMemo(() => {
    switch (selection.type) {
      case 'all':
        return 'All processes';
      case 'function':
        return selection.label;
      case 'maturity':
        return MATURITY_LABELS.find((m) => m.status === selection.status)?.label ?? selection.status;
      case 'smart':
        return 'Has workflow';
      case 'collection':
        return selection.name;
      case 'search':
        return `Search: “${selection.q}”`;
    }
  }, [selection]);

  // ── Checkbox helpers ──────────────────────────────────────────────────────
  const toggle = (id: string, on?: boolean) => {
    setChecked((prev) => {
      const next = new Set(prev);
      const shouldAdd = on ?? !next.has(id);
      if (shouldAdd) next.add(id);
      else next.delete(id);
      return next;
    });
  };
  const toggleMany = (ids: string[], on: boolean) => {
    setChecked((prev) => {
      const next = new Set(prev);
      for (const id of ids) {
        if (on) next.add(id);
        else next.delete(id);
      }
      return next;
    });
  };
  const allProcessIds = items.processes.map((p) => p.id);
  const allChecked = allProcessIds.length > 0 && allProcessIds.every((id) => checked.has(id));

  // ── Collection mutations ──────────────────────────────────────────────────
  const handleApiError = async (res: Response, fallback: string) => {
    try {
      const body = await res.json();
      setError(body?.error?.message ?? fallback);
    } catch {
      setError(fallback);
    }
  };

  const createCollection = async () => {
    const name = newName.trim();
    if (!name || busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/knowledge/collections', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name }),
      });
      if (!res.ok) return handleApiError(res, 'Failed to create collection');
      setNewName('');
      setCreating(false);
      await fetchSidebar();
    } finally {
      setBusy(false);
    }
  };

  const renameCollection = async (id: string) => {
    const name = renameValue.trim();
    if (!name || busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/knowledge/collections/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name }),
      });
      if (!res.ok) return handleApiError(res, 'Failed to rename collection');
      setRenamingId(null);
      if (selection.type === 'collection' && selection.id === id) {
        setSelection({ type: 'collection', id, name });
      }
      await fetchSidebar();
    } finally {
      setBusy(false);
    }
  };

  const deleteCollection = async (id: string, name: string) => {
    if (busy) return;
    if (!window.confirm(`Delete collection “${name}”? Processes themselves are not deleted.`)) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/knowledge/collections/${id}`, { method: 'DELETE' });
      if (!res.ok) return handleApiError(res, 'Failed to delete collection');
      if (selection.type === 'collection' && selection.id === id) setSelection({ type: 'all' });
      await fetchSidebar();
    } finally {
      setBusy(false);
    }
  };

  const addToCollection = async (collectionId: string) => {
    if (checked.size === 0 || busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/knowledge/collections/${collectionId}/items`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ library_process_ids: [...checked] }),
      });
      if (!res.ok) return handleApiError(res, 'Failed to add to collection');
      setChecked(new Set());
      await fetchSidebar();
      if (selection.type === 'collection' && selection.id === collectionId) await fetchItems();
    } finally {
      setBusy(false);
    }
  };

  const removeFromCollection = async () => {
    if (selection.type !== 'collection' || checked.size === 0 || busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/knowledge/collections/${selection.id}/items`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ library_process_ids: [...checked] }),
      });
      if (!res.ok) return handleApiError(res, 'Failed to remove from collection');
      setChecked(new Set());
      await Promise.all([fetchSidebar(), fetchItems()]);
    } finally {
      setBusy(false);
    }
  };

  const fmtDate = (d: string) =>
    new Date(d).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });

  const emptyMessage =
    selection.type === 'collection'
      ? 'No processes in this collection yet — select processes elsewhere and use Add to collection.'
      : 'No processes match this selection.';

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold">Knowledge Manager</h1>
        <p className="text-sm text-muted-foreground">
          Browse the process library by function, maturity, workflows, and custom collections.
        </p>
      </div>

      {error && (
        <div className="flex items-center justify-between rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
          <span>{error}</span>
          <button type="button" className="underline" onClick={() => setError(null)}>
            dismiss
          </button>
        </div>
      )}

      <div className="flex flex-col md:flex-row gap-4 items-stretch md:items-start">
        {/* ── Left rail ──────────────────────────────────────────────────── */}
        <aside className="w-full md:w-64 md:flex-shrink-0 rounded-lg border bg-card p-2 space-y-4">
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search processes…"
            className="h-8 text-xs"
          />

          <RailSection title="Business Functions">
            {(sidebar?.functions ?? []).map((f) => (
              <RailRow
                key={f.id}
                label={f.label}
                count={f.count}
                active={selection.type === 'function' && selection.id === f.id}
                onClick={() => select({ type: 'function', id: f.id, label: f.label })}
              />
            ))}
            {!sidebar && <div className="px-2 py-1 text-xs text-muted-foreground">Loading…</div>}
          </RailSection>

          <RailSection title="Maturity">
            {MATURITY_LABELS.map((m) => (
              <RailRow
                key={m.status}
                label={m.label}
                count={sidebar?.maturity[m.status] ?? 0}
                active={selection.type === 'maturity' && selection.status === m.status}
                onClick={() => select({ type: 'maturity', status: m.status })}
              />
            ))}
            <RailRow
              label="Has workflow"
              count={sidebar?.hasWorkflowCount ?? 0}
              active={selection.type === 'smart'}
              onClick={() => select({ type: 'smart', id: 'has_workflow' })}
            />
          </RailSection>

          <RailSection
            title="Collections"
            action={
              <button
                type="button"
                title="New collection"
                onClick={() => {
                  setCreating((v) => !v);
                  setNewName('');
                }}
                className="rounded p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            }
          >
            {creating && (
              <div className="flex items-center gap-1 px-2 pb-1">
                <Input
                  autoFocus
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') createCollection();
                    if (e.key === 'Escape') setCreating(false);
                  }}
                  placeholder="Collection name"
                  className="h-7 text-xs"
                />
                <Button size="sm" className="h-7 px-2 text-xs" onClick={createCollection} disabled={busy}>
                  Add
                </Button>
              </div>
            )}
            {(sidebar?.collections ?? []).map((c) =>
              renamingId === c.id ? (
                <div key={c.id} className="flex items-center gap-1 px-2 py-0.5">
                  <Input
                    autoFocus
                    value={renameValue}
                    onChange={(e) => setRenameValue(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') renameCollection(c.id);
                      if (e.key === 'Escape') setRenamingId(null);
                    }}
                    className="h-7 text-xs"
                  />
                  <Button
                    size="sm"
                    className="h-7 px-2 text-xs"
                    onClick={() => renameCollection(c.id)}
                    disabled={busy}
                  >
                    Save
                  </Button>
                </div>
              ) : (
                <div key={c.id} className="group flex items-center">
                  <RailRow
                    label={c.name}
                    count={c.count}
                    active={selection.type === 'collection' && selection.id === c.id}
                    onClick={() => select({ type: 'collection', id: c.id, name: c.name })}
                  />
                  <div className="hidden shrink-0 items-center gap-0.5 pl-1 group-hover:flex">
                    <button
                      type="button"
                      title="Rename"
                      onClick={() => {
                        setRenamingId(c.id);
                        setRenameValue(c.name);
                      }}
                      className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
                    >
                      <Pencil className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      title="Delete"
                      onClick={() => deleteCollection(c.id, c.name)}
                      className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-red-600"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              ),
            )}
            {sidebar && sidebar.collections.length === 0 && !creating && (
              <div className="px-2 py-1 text-xs text-muted-foreground">
                No collections yet — click + to create one.
              </div>
            )}
          </RailSection>
        </aside>

        {/* ── Right pane ─────────────────────────────────────────────────── */}
        <div className="min-w-0 flex-1 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-medium">
              {selectionLabel}
              {loading && <span className="ml-2 text-xs text-muted-foreground">loading…</span>}
            </h2>
          </div>

          {checked.size > 0 && (
            <div className="flex flex-wrap items-center gap-2 rounded-md border bg-muted/50 px-3 py-2">
              <span className="text-xs font-medium">{checked.size} selected</span>
              <select
                className="h-7 rounded-md border bg-background px-2 text-xs"
                value=""
                onChange={(e) => {
                  if (e.target.value) addToCollection(e.target.value);
                  e.target.value = '';
                }}
                disabled={busy || (sidebar?.collections.length ?? 0) === 0}
              >
                <option value="">
                  {(sidebar?.collections.length ?? 0) === 0
                    ? 'No collections — create one first'
                    : 'Add to collection →'}
                </option>
                {(sidebar?.collections ?? []).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              {selection.type === 'collection' && (
                <Button
                  variant="outline"
                  size="sm"
                  className="h-7 text-xs text-red-600"
                  onClick={removeFromCollection}
                  disabled={busy}
                >
                  Remove from collection
                </Button>
              )}
              <Button
                variant="ghost"
                size="sm"
                className="h-7 text-xs"
                onClick={() => setChecked(new Set())}
              >
                Clear
              </Button>
            </div>
          )}

          {/* Processes */}
          <SectionShell
            title="Processes"
            count={items.processes.length}
            collapsed={collapsed.processes}
            onToggle={() => setCollapsed((c) => ({ ...c, processes: !c.processes }))}
          >
            {items.processes.length === 0 ? (
              <EmptyRow message={emptyMessage} />
            ) : (
              <Table className="min-w-[640px] text-xs">
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-8">
                      <input
                        type="checkbox"
                        checked={allChecked}
                        onChange={(e) => toggleMany(allProcessIds, e.target.checked)}
                        aria-label="Select all processes"
                      />
                    </TableHead>
                    <TableHead>Name</TableHead>
                    <TableHead>Function</TableHead>
                    <TableHead>Maturity</TableHead>
                    <TableHead>Depth</TableHead>
                    <TableHead>Applied / Succeeded</TableHead>
                    <TableHead>Updated</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {items.processes.map((p) => (
                    <TableRow key={p.id}>
                      <TableCell>
                        <input
                          type="checkbox"
                          checked={checked.has(p.id)}
                          onChange={(e) => toggle(p.id, e.target.checked)}
                          aria-label={`Select ${p.name}`}
                        />
                      </TableCell>
                      <TableCell className="max-w-[280px]">
                        <Link href={`/library/${p.id}`} className="block truncate hover:underline" title={p.name}>
                          {p.name}
                        </Link>
                      </TableCell>
                      <TableCell className="text-muted-foreground">
                        {p.functionLabel ?? p.businessFunction}
                      </TableCell>
                      <TableCell>
                        <StatusBadge status={p.status} />
                      </TableCell>
                      <TableCell className="tabular-nums">
                        {Math.round(Number(p.depthScore) * 100)}%
                      </TableCell>
                      <TableCell className="tabular-nums">
                        {p.timesApplied} / {p.timesSucceeded}
                      </TableCell>
                      <TableCell className="text-muted-foreground">{fmtDate(p.updatedAt)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </SectionShell>

          {/* Workflows */}
          <SectionShell
            title="Workflows"
            count={items.workflows.length}
            collapsed={collapsed.workflows}
            onToggle={() => setCollapsed((c) => ({ ...c, workflows: !c.workflows }))}
          >
            {items.workflows.length === 0 ? (
              <EmptyRow message="No generated n8n workflows in this selection." />
            ) : (
              <Table className="min-w-[720px] text-xs">
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-8" />
                    <TableHead>Name</TableHead>
                    <TableHead>Latest version</TableHead>
                    <TableHead>Valid</TableHead>
                    <TableHead>In n8n</TableHead>
                    <TableHead>JSON</TableHead>
                    <TableHead>Generated at</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {items.workflows.map((w) => (
                    <TableRow key={w.artifactId}>
                      <TableCell>
                        <input
                          type="checkbox"
                          checked={checked.has(w.libraryProcessId)}
                          onChange={(e) => toggle(w.libraryProcessId, e.target.checked)}
                          aria-label={`Select ${w.name}`}
                        />
                      </TableCell>
                      <TableCell className="max-w-[280px]">
                        <Link
                          href={`/library/${w.libraryProcessId}/workflow`}
                          className="block truncate hover:underline"
                          title={w.name}
                        >
                          {w.name}
                        </Link>
                      </TableCell>
                      <TableCell className="tabular-nums">v{w.latestVersion}</TableCell>
                      <TableCell>
                        {w.valid === true ? (
                          <Badge className="bg-emerald-600 text-white">valid</Badge>
                        ) : w.valid === false ? (
                          <Badge variant="destructive">invalid</Badge>
                        ) : (
                          <Badge variant="outline">unknown</Badge>
                        )}
                      </TableCell>
                      <TableCell>
                        {w.n8nWorkflowId ? (
                          <a
                            href={`http://localhost:5678/workflow/${w.n8nWorkflowId}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="underline hover:text-foreground"
                          >
                            open in n8n
                          </a>
                        ) : (
                          <span className="text-muted-foreground">not imported</span>
                        )}
                      </TableCell>
                      <TableCell>
                        <a
                          href={`/api/workflow-artifacts/${w.artifactId}/json`}
                          className="underline hover:text-foreground"
                        >
                          download
                        </a>
                      </TableCell>
                      <TableCell className="text-muted-foreground">{fmtDate(w.generatedAt)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </SectionShell>

          {/* Sources */}
          <SectionShell
            title="Sources"
            count={items.sources.length}
            collapsed={collapsed.sources}
            onToggle={() => setCollapsed((c) => ({ ...c, sources: !c.sources }))}
          >
            {items.sources.length === 0 ? (
              <EmptyRow message="No source videos in this selection." />
            ) : (
              <Table className="min-w-[560px] text-xs">
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-8" />
                    <TableHead>Title</TableHead>
                    <TableHead>Channel</TableHead>
                    <TableHead>Processes</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {items.sources.map((s) => {
                    const allSelected = s.processIds.every((id) => checked.has(id));
                    return (
                      <TableRow key={s.submissionId}>
                        <TableCell>
                          <input
                            type="checkbox"
                            checked={allSelected}
                            onChange={(e) => toggleMany(s.processIds, e.target.checked)}
                            aria-label={`Select processes from ${s.title ?? 'source'}`}
                            title="Selects all processes from this source"
                          />
                        </TableCell>
                        <TableCell className="max-w-[320px]">
                          <Link
                            href={`/submissions/${s.submissionId}`}
                            className="block truncate hover:underline"
                            title={s.title ?? s.submissionId}
                          >
                            {s.title ?? `Submission ${s.submissionId.slice(0, 8)}…`}
                          </Link>
                        </TableCell>
                        <TableCell className="text-muted-foreground">
                          {s.channelName ?? '—'}
                        </TableCell>
                        <TableCell className="tabular-nums">{s.processCount}</TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            )}
          </SectionShell>
        </div>
      </div>
    </div>
  );
}
