/**
 * Content snapshot builder (M4 library core).
 *
 * A library process carries a frozen copy of its source process content so
 * the library entry stays usable even if the source submission is
 * reprocessed or deleted.
 */

import { asc, eq } from 'drizzle-orm';
import { db } from '@/lib/db/connection';
import {
  processSteps,
  techniques,
  processTools,
  commonMistakes,
  processMetrics,
  decisionFrameworks,
} from '@/lib/db/schema';

export interface ContentSnapshot {
  steps: {
    step_number: number;
    title: string;
    instruction: string;
    tips: unknown;
    gotchas: unknown;
    expected_duration: string | null;
    citation: { start: string | null; end: string | null; quote: string | null };
    confidence: number | null;
  }[];
  techniques: {
    name: string;
    description: string;
    implementation: string | null;
    when_to_use: string | null;
    when_not_to_use: string | null;
  }[];
  tools: {
    tool_name: string;
    purpose: string | null;
    is_required: boolean;
    alternatives: unknown;
  }[];
  common_mistakes: {
    mistake: string;
    consequence: string | null;
    fix: string | null;
  }[];
  metrics: {
    metric_name: string;
    value: string;
    citation: string | null;
    verified: boolean;
  }[];
  decision_frameworks: {
    name: string;
    description: string;
    options: unknown;
    recommendation: string | null;
  }[];
}

/** Read all child content of a process into a frozen jsonb payload. */
export async function buildContentSnapshot(processId: string): Promise<ContentSnapshot> {
  const [steps, techs, tools, mistakes, metrics, frameworks] = await Promise.all([
    db
      .select()
      .from(processSteps)
      .where(eq(processSteps.processId, processId))
      .orderBy(asc(processSteps.stepNumber)),
    db.select().from(techniques).where(eq(techniques.processId, processId)),
    db.select().from(processTools).where(eq(processTools.processId, processId)),
    db.select().from(commonMistakes).where(eq(commonMistakes.processId, processId)),
    db.select().from(processMetrics).where(eq(processMetrics.processId, processId)),
    db
      .select()
      .from(decisionFrameworks)
      .where(eq(decisionFrameworks.processId, processId)),
  ]);

  return {
    steps: steps.map((s) => ({
      step_number: s.stepNumber,
      title: s.title,
      instruction: s.instruction,
      tips: s.tips,
      gotchas: s.gotchas,
      expected_duration: s.expectedDuration,
      citation: {
        start: s.citationTimestampStart,
        end: s.citationTimestampEnd,
        quote: s.citationQuote,
      },
      confidence: s.confidence != null ? Number(s.confidence) : null,
    })),
    techniques: techs.map((t) => ({
      name: t.name,
      description: t.description,
      implementation: t.implementation,
      when_to_use: t.whenToUse,
      when_not_to_use: t.whenNotToUse,
    })),
    tools: tools.map((t) => ({
      tool_name: t.toolName,
      purpose: t.purpose,
      is_required: t.isRequired,
      alternatives: t.alternatives,
    })),
    common_mistakes: mistakes.map((m) => ({
      mistake: m.mistake,
      consequence: m.consequence,
      fix: m.fix,
    })),
    metrics: metrics.map((m) => ({
      metric_name: m.metricName,
      value: m.value,
      citation: m.citation,
      verified: m.verified,
    })),
    decision_frameworks: frameworks.map((f) => ({
      name: f.name,
      description: f.description,
      options: f.options,
      recommendation: f.recommendation,
    })),
  };
}
