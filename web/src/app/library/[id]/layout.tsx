import type { Metadata } from 'next';
import { eq } from 'drizzle-orm';
import { db } from '@/lib/db/connection';
import { libraryProcesses } from '@/lib/db/schema';

/**
 * Dynamic tab title: the process name (applies to the detail page and the
 * /workflow designer child route). The pages themselves are client
 * components, so the title lives in this server layout.
 */
export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  try {
    const [row] = await db
      .select({ name: libraryProcesses.name })
      .from(libraryProcesses)
      .where(eq(libraryProcesses.id, id))
      .limit(1);
    if (row) return { title: `${row.name} — Process Library` };
  } catch {
    // invalid id format etc. — fall through to the generic title
  }
  return { title: 'Process Library' };
}

export default function LibraryProcessLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}
