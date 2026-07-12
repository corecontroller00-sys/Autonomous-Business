import type { Metadata } from 'next';
import { desc, eq } from 'drizzle-orm';
import { db } from '@/lib/db/connection';
import { sourceDocuments } from '@/lib/db/schema';

/** Dynamic tab title: the source video's title (detail + package pages). */
export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  try {
    const [row] = await db
      .select({ title: sourceDocuments.title })
      .from(sourceDocuments)
      .where(eq(sourceDocuments.submissionId, id))
      .orderBy(desc(sourceDocuments.createdAt))
      .limit(1);
    if (row?.title) return { title: `${row.title} — Submission` };
  } catch {
    // invalid id format etc. — fall through
  }
  return { title: 'Submission' };
}

export default function SubmissionLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}
