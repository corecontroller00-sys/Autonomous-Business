'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import Link from 'next/link';

interface SubmitSuccess {
  id: string;
  status: string;
}

interface ApiError {
  error: {
    code: string;
    message: string;
    details?: Record<string, unknown>;
  };
}

export default function SubmitPage() {
  const [url, setUrl] = useState('');
  const [source, setSource] = useState('human');
  const [annotations, setAnnotations] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [success, setSuccess] = useState<SubmitSuccess | null>(null);
  const [error, setError] = useState<ApiError | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setSuccess(null);

    try {
      const res = await fetch('/api/submissions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url, source, annotations: annotations || undefined }),
      });

      const data = await res.json();

      if (!res.ok) {
        setError(data as ApiError);
      } else {
        setSuccess(data as SubmitSuccess);
        setUrl('');
        setAnnotations('');
      }
    } catch {
      setError({ error: { code: 'NETWORK_ERROR', message: 'Network error — check your connection.' } });
    } finally {
      setSubmitting(false);
    }
  }

  function getErrorMessage(code: string): string {
    const messages: Record<string, string> = {
      INVALID_URL: 'Please enter a valid YouTube URL.',
      DUPLICATE_URL: 'This URL has already been submitted.',
      SOURCE_UNAVAILABLE: 'This video is unavailable or private.',
      RATE_LIMITED: 'You have exceeded the submission limit. Try again later.',
    };
    return messages[code] ?? 'Something went wrong. Please try again.';
  }

  return (
    <div className="max-w-lg mx-auto">
      <Card>
        <CardHeader>
          <CardTitle>Submit a Business Idea</CardTitle>
          <CardDescription>
            Paste a YouTube URL to extract and analyze the business idea.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {success ? (
            <div className="space-y-4">
              <div className="rounded-md bg-green-50 border border-green-200 p-4 text-sm text-green-800">
                <p className="font-medium">Submission queued!</p>
                <p className="mt-1 text-green-700">
                  Submission ID: <code className="font-mono text-xs">{success.id}</code>
                </p>
              </div>
              <div className="flex gap-2">
                <Button asChild variant="outline" size="sm">
                  <Link href={`/submissions/${success.id}`}>View Status</Link>
                </Button>
                <Button variant="ghost" size="sm" onClick={() => setSuccess(null)}>
                  Submit Another
                </Button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="url">YouTube URL <span className="text-destructive">*</span></Label>
                <Input
                  id="url"
                  type="url"
                  placeholder="https://www.youtube.com/watch?v=..."
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  required
                  disabled={submitting}
                />
                {error?.error.code === 'INVALID_URL' && (
                  <p className="text-xs text-destructive">{getErrorMessage('INVALID_URL')}</p>
                )}
                {error?.error.code === 'DUPLICATE_URL' && (
                  <p className="text-xs text-destructive">
                    {getErrorMessage('DUPLICATE_URL')}
                    {typeof error.error.details?.existingId === 'string' && (
                      <Link
                        href={`/submissions/${error.error.details.existingId}`}
                        className="ml-1 underline"
                      >
                        View existing
                      </Link>
                    )}
                  </p>
                )}
                {error?.error.code === 'SOURCE_UNAVAILABLE' && (
                  <p className="text-xs text-destructive">{getErrorMessage('SOURCE_UNAVAILABLE')}</p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="source">Source</Label>
                <Select value={source} onValueChange={setSource} disabled={submitting}>
                  <SelectTrigger id="source">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="human">Human</SelectItem>
                    <SelectItem value="automation">Automation</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="annotations">Annotations <span className="text-muted-foreground text-xs">(optional)</span></Label>
                <Textarea
                  id="annotations"
                  placeholder="Focus on pricing strategy, assume beginner audience..."
                  value={annotations}
                  onChange={(e) => setAnnotations(e.target.value)}
                  rows={3}
                  disabled={submitting}
                />
              </div>

              {error && error.error.code !== 'INVALID_URL' && error.error.code !== 'DUPLICATE_URL' && error.error.code !== 'SOURCE_UNAVAILABLE' && (
                <div className="rounded-md bg-red-50 border border-red-200 p-3 text-xs text-red-700">
                  {getErrorMessage(error.error.code)}
                </div>
              )}

              {error?.error.code === 'RATE_LIMITED' && (
                <div className="rounded-md bg-red-50 border border-red-200 p-3 text-xs text-red-700">
                  {getErrorMessage('RATE_LIMITED')}
                </div>
              )}

              <Button type="submit" className="w-full" disabled={submitting}>
                {submitting ? 'Submitting…' : 'Submit Idea'}
              </Button>
            </form>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
