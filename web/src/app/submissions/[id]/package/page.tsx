import Link from 'next/link';
import {
  loadSubmissionPackageData,
  packageSlug,
  renderPackageFiles,
} from '@/lib/render/package-renderer';

// Server component: renders the Cowork-style Markdown package for a
// submission with a file-list sidebar, a plain-text preview, and a zip
// download button (served by /api/submissions/[id]/package).
export default async function SubmissionPackagePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ file?: string }>;
}) {
  const { id } = await params;
  const { file } = await searchParams;

  const data = await loadSubmissionPackageData(id);

  if (!data) {
    return (
      <div className="text-center py-16">
        <p className="text-muted-foreground mb-4">Submission not found.</p>
        <Link href="/dashboard" className="text-sm underline">
          Back to Dashboard
        </Link>
      </div>
    );
  }

  if (data.processes.length === 0) {
    return (
      <div className="text-center py-16 space-y-3">
        <p className="text-muted-foreground">
          No processes have been extracted for this submission yet, so there is no package to
          render.
        </p>
        <Link href={`/submissions/${id}`} className="text-sm underline">
          Back to submission
        </Link>
      </div>
    );
  }

  const files = renderPackageFiles(data);
  const selected = files.find((f) => f.path === file) ?? files[0];

  return (
    <div className="space-y-4">
      <div className="text-xs text-muted-foreground">
        <Link href="/dashboard" className="hover:underline">
          Dashboard
        </Link>
        {' / '}
        <Link href={`/submissions/${id}`} className="hover:underline font-mono">
          {id.slice(0, 8)}…
        </Link>
        {' / '}
        <span>package</span>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 sm:gap-4">
        <div className="min-w-0">
          <h1 className="text-lg font-semibold leading-snug truncate">
            {data.source.title ?? data.source.url}
          </h1>
          <p className="text-xs text-muted-foreground">
            Markdown package · {files.length} files · {data.processes.length} process
            {data.processes.length === 1 ? '' : 'es'}
          </p>
        </div>
        <a
          href={`/api/submissions/${id}/package`}
          className="flex-shrink-0 inline-flex items-center rounded-md border bg-background px-3 py-1.5 text-sm font-medium shadow-sm hover:bg-accent"
          download={`${packageSlug(data)}-package.zip`}
        >
          Download zip
        </a>
      </div>

      <div className="flex flex-col md:flex-row gap-4 items-stretch md:items-start">
        {/* File list sidebar */}
        <nav className="w-full md:w-64 md:flex-shrink-0 rounded-lg border bg-card p-2 space-y-0.5">
          {files.map((f) => (
            <Link
              key={f.path}
              href={`/submissions/${id}/package?file=${encodeURIComponent(f.path)}`}
              className={`block rounded px-2 py-1.5 text-xs font-mono truncate ${
                f.path === selected.path
                  ? 'bg-accent font-semibold'
                  : 'text-muted-foreground hover:bg-accent/50'
              }`}
            >
              {f.path}
            </Link>
          ))}
        </nav>

        {/* Markdown preview (plain text — no markdown renderer dependency) */}
        <div className="min-w-0 flex-1 rounded-lg border bg-card">
          <div className="flex items-center justify-between border-b px-3 py-2">
            <span className="text-xs font-mono text-muted-foreground">{selected.path}</span>
            <a
              href={`/api/submissions/${id}/package?file=${encodeURIComponent(selected.path)}`}
              className="text-xs underline text-muted-foreground hover:text-foreground"
              target="_blank"
              rel="noopener noreferrer"
            >
              raw
            </a>
          </div>
          <pre className="overflow-x-auto whitespace-pre-wrap p-4 text-xs leading-relaxed font-mono">
            {selected.content}
          </pre>
        </div>
      </div>
    </div>
  );
}
