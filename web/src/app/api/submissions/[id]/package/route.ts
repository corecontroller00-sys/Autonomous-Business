import { NextRequest } from 'next/server';
import { strToU8, zipSync } from 'fflate';
import { apiError } from '@/lib/api/errors';
import {
  loadSubmissionPackageData,
  packageSlug,
  renderPackageFiles,
} from '@/lib/render/package-renderer';

// ---------------------------------------------------------------------------
// GET /api/submissions/[id]/package
//   → zip of the full Cowork-style Markdown package
// GET /api/submissions/[id]/package?file=<path>
//   → a single package file as text/markdown
// ---------------------------------------------------------------------------
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;

  const data = await loadSubmissionPackageData(id);
  if (!data) return apiError('NOT_FOUND', 'Submission not found', 404);
  if (data.processes.length === 0) {
    return apiError(
      'NO_PROCESSES',
      'No processes have been extracted for this submission yet',
      422,
    );
  }

  const files = renderPackageFiles(data);

  const filePath = req.nextUrl.searchParams.get('file');
  if (filePath) {
    const file = files.find((f) => f.path === filePath);
    if (!file) {
      return apiError('FILE_NOT_FOUND', `No such file in package: ${filePath}`, 404, {
        available: files.map((f) => f.path),
      });
    }
    return new Response(file.content, {
      headers: { 'Content-Type': 'text/markdown; charset=utf-8' },
    });
  }

  const zipInput: Record<string, Uint8Array> = {};
  for (const file of files) {
    zipInput[file.path] = strToU8(file.content);
  }
  const zipped = zipSync(zipInput);

  return new Response(new Uint8Array(zipped), {
    headers: {
      'Content-Type': 'application/zip',
      'Content-Disposition': `attachment; filename="${packageSlug(data)}-package.zip"`,
    },
  });
}
