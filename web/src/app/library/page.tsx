'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

type LibraryStatus = 'candidate' | 'validated' | 'proven' | 'archived';

interface LibraryProcessRow {
  id: string;
  name: string;
  summary: string | null;
  category: string;
  businessFunction: string;
  goal: string;
  status: LibraryStatus;
  depthScore: string;
  citationVerificationRate: string | null;
  timesSuggested: number;
  timesApplied: number;
  timesSucceeded: number;
  promotedBy: string;
  promotedAt: string;
  sourceSubmissionId: string;
  sourceUrl: string | null;
  sourceTitle: string | null;
  reusableWorkflowJson: unknown;
  n8nWorkflowId: string | null;
}

const STATUS_OPTIONS: { value: string; label: string }[] = [
  { value: 'all', label: 'All statuses' },
  { value: 'candidate', label: 'Candidate' },
  { value: 'validated', label: 'Validated' },
  { value: 'proven', label: 'Proven' },
  { value: 'archived', label: 'Archived' },
];

const FUNCTION_OPTIONS: { value: string; label: string }[] = [
  { value: 'all', label: 'All functions' },
  { value: 'product_development', label: 'Product Development' },
  { value: 'customer_acquisition', label: 'Customer Acquisition' },
  { value: 'monetization_pricing', label: 'Monetization & Pricing' },
  { value: 'fulfillment_delivery', label: 'Fulfillment & Delivery' },
  { value: 'retention_growth', label: 'Retention & Growth' },
  { value: 'operations', label: 'Operations' },
  { value: 'analytics_measurement', label: 'Analytics & Measurement' },
  { value: 'other', label: 'Other' },
];

const FUNCTION_LABELS: Record<string, string> = Object.fromEntries(
  FUNCTION_OPTIONS.filter((o) => o.value !== 'all').map((o) => [o.value, o.label]),
);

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

export default function LibraryPage() {
  const [items, setItems] = useState<LibraryProcessRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState('all');
  const [functionFilter, setFunctionFilter] = useState('all');
  const [search, setSearch] = useState('');

  const fetchLibrary = useCallback(async () => {
    try {
      const params = new URLSearchParams();
      if (statusFilter !== 'all') params.set('status', statusFilter);
      if (functionFilter !== 'all') params.set('function', functionFilter);
      if (search.trim()) params.set('q', search.trim());
      const res = await fetch(`/api/library?${params}`);
      if (!res.ok) return;
      const data = await res.json();
      setItems(data.data ?? []);
    } finally {
      setLoading(false);
    }
  }, [statusFilter, functionFilter, search]);

  useEffect(() => {
    setLoading(true);
    const timeout = setTimeout(fetchLibrary, search ? 300 : 0);
    return () => clearTimeout(timeout);
  }, [fetchLibrary, search]);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold">Process Library</h1>
          <p className="text-sm text-muted-foreground">
            {items.length} reusable process{items.length !== 1 ? 'es' : ''}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger size="sm" className="w-full sm:w-[160px]">
            <SelectValue placeholder="Status" />
          </SelectTrigger>
          <SelectContent>
            {STATUS_OPTIONS.map((o) => (
              <SelectItem key={o.value} value={o.value}>
                {o.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={functionFilter} onValueChange={setFunctionFilter}>
          <SelectTrigger size="sm" className="w-full sm:w-[210px]">
            <SelectValue placeholder="Business function" />
          </SelectTrigger>
          <SelectContent>
            {FUNCTION_OPTIONS.map((o) => (
              <SelectItem key={o.value} value={o.value}>
                {o.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search by name..."
          className="h-8 w-full sm:w-[240px]"
        />
      </div>

      {loading ? (
        <div className="text-sm text-muted-foreground py-8 text-center">Loading...</div>
      ) : items.length === 0 ? (
        <div className="text-sm text-muted-foreground py-8 text-center">
          No library processes found. High-depth processes are promoted automatically
          after analysis, or promote one from a submission page.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {items.map((item) => (
            <Card key={item.id} className="flex flex-col">
              <CardHeader>
                <div className="flex items-start justify-between gap-2">
                  <CardTitle className="text-sm leading-snug">
                    <Link href={`/library/${item.id}`} className="hover:underline">
                      {item.name}
                    </Link>
                  </CardTitle>
                  <StatusBadge status={item.status} />
                </div>
                <div className="flex flex-wrap gap-1.5 pt-1">
                  <Badge variant="outline" className="text-[10px]">
                    {FUNCTION_LABELS[item.businessFunction] ?? item.businessFunction}
                  </Badge>
                  <Badge variant="ghost" className="text-[10px] capitalize">
                    {item.category.replace('_', ' ')}
                  </Badge>
                  {item.reusableWorkflowJson != null && (
                    <Badge className="text-[10px] bg-sky-600 text-white">Workflow</Badge>
                  )}
                </div>
              </CardHeader>
              <CardContent className="flex flex-col gap-3 mt-auto">
                <div className="flex items-center gap-4 text-xs text-muted-foreground">
                  <span title="Depth score">
                    Depth{' '}
                    <span className="font-medium text-foreground">
                      {Math.round(Number(item.depthScore) * 100)}%
                    </span>
                  </span>
                  <span title="Times applied / times succeeded">
                    Applied{' '}
                    <span className="font-medium text-foreground">
                      {item.timesApplied}
                    </span>
                    {' / '}
                    Succeeded{' '}
                    <span className="font-medium text-foreground">
                      {item.timesSucceeded}
                    </span>
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <Link
                    href={`/submissions/${item.sourceSubmissionId}`}
                    className="text-xs text-muted-foreground hover:text-foreground hover:underline truncate"
                    title={item.sourceTitle ?? item.sourceUrl ?? 'Source submission'}
                  >
                    {item.sourceTitle ?? 'Source submission'}
                  </Link>
                  <Button asChild variant="ghost" size="sm" className="h-7 text-xs shrink-0">
                    <Link href={`/library/${item.id}`}>View</Link>
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
