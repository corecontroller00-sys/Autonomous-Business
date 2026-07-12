/**
 * Quality signals for library promotion (M4 library core).
 */

import { eq } from 'drizzle-orm';
import { db } from '@/lib/db/connection';
import { processSteps } from '@/lib/db/schema';

export interface QualitySignals {
  /**
   * Fraction of citation-verified steps among steps that have been checked
   * (citation_verified IS NOT NULL). Null when no step has been verified yet.
   */
  citationVerificationRate: number | null;
  /** Average step confidence over steps with a confidence value. Null if none. */
  avgStepConfidence: number | null;
}

export async function computeQualitySignals(processId: string): Promise<QualitySignals> {
  const steps = await db
    .select({
      citationVerified: processSteps.citationVerified,
      confidence: processSteps.confidence,
    })
    .from(processSteps)
    .where(eq(processSteps.processId, processId));

  const checked = steps.filter((s) => s.citationVerified != null);
  const citationVerificationRate =
    checked.length > 0
      ? checked.filter((s) => s.citationVerified === true).length / checked.length
      : null;

  const withConfidence = steps.filter((s) => s.confidence != null);
  const avgStepConfidence =
    withConfidence.length > 0
      ? withConfidence.reduce((sum, s) => sum + Number(s.confidence), 0) /
        withConfidence.length
      : null;

  return { citationVerificationRate, avgStepConfidence };
}
