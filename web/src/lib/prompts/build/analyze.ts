/**
 * Phase 02 — ANALYZE prompt builder (process-centric model).
 *
 * Ported from the deployed n8n "Build Analysis Prompt" Code node in
 * web/scripts/update-n8n-analyze-workflow.mjs (workflow NMvVGqFKQZsFQFxOG0IAM).
 * prompts/02-analyze.md is an export of the same deployed prompt — no
 * deployed-vs-template differences.
 */
import { asc, desc, eq } from 'drizzle-orm';
import { db } from '@/lib/db/connection';
import {
  processes,
  processSteps,
  techniques,
  decisionFrameworks,
  commonMistakes,
  processTools,
  processMetrics,
  processAssumptions,
  sourceDocuments,
} from '@/lib/db/schema';
import {
  parseTranscript,
  timestampToSeconds,
} from '@/lib/verification/citation-verify';
import { JSON_ONLY_HEADER, joinJsonArray, requireFound } from './shared';

// ---------------------------------------------------------------------------
// Plain data shapes (mirror the json_build_object aggregates the n8n Fetch
// node produced, so the formatting logic stays a verbatim port).
// ---------------------------------------------------------------------------

export interface AnalyzeStepData {
  step_number: number;
  title: string;
  instruction: string;
  tips?: unknown;
  gotchas?: unknown;
  expected_duration?: string | null;
  confidence?: string | number | null;
}

export interface AnalyzeTechniqueData {
  name: string;
  description: string;
  implementation?: string | null;
  when_to_use?: string | null;
}

export interface AnalyzeFrameworkData {
  name: string;
  description: string;
  options: unknown;
  recommendation?: string | null;
}

export interface AnalyzeMistakeData {
  mistake: string;
  consequence?: string | null;
  fix?: string | null;
}

export interface AnalyzeToolData {
  tool_name: string;
  purpose?: string | null;
  is_required: boolean;
  alternatives?: unknown;
}

export interface AnalyzeMetricData {
  metric_name: string;
  value: string;
  citation?: string | null;
  verified: boolean;
}

export interface AnalyzeAssumptionData {
  statement: string;
  risk_level?: string | null;
  your_context?: string | null;
}

export interface AnalyzePromptData {
  name: string;
  category: string;
  goal: string;
  depth_score: string | number;
  expected_outcome?: string | null;
  prerequisites?: unknown;
  steps: AnalyzeStepData[];
  techniques: AnalyzeTechniqueData[];
  decision_frameworks: AnalyzeFrameworkData[];
  common_mistakes: AnalyzeMistakeData[];
  tools: AnalyzeToolData[];
  metrics: AnalyzeMetricData[];
  assumptions: AnalyzeAssumptionData[];
  /** Transcript slices around each step's citation range — raw evidence for
   *  withheld/gatekeeping detection (M3, decision D5). */
  transcript_excerpts?: string | null;
}

// ---------------------------------------------------------------------------
// Pure formatting
// ---------------------------------------------------------------------------

export function formatAnalyzePrompt(data: AnalyzePromptData): string {
  const stepsText =
    data.steps.length === 0
      ? 'No process steps were extracted from the source.'
      : data.steps
          .map(
            (s) =>
              `${s.step_number}. **${s.title}** — ${s.instruction}` +
              (s.tips ? ` Tips: ${JSON.stringify(s.tips)}` : '') +
              (s.gotchas ? ` Gotchas: ${JSON.stringify(s.gotchas)}` : '') +
              (s.expected_duration ? ` (Duration: ${s.expected_duration})` : '') +
              ` [confidence: ${s.confidence ?? 'N/A'}]`,
          )
          .join('\n');

  const techniquesText =
    data.techniques.length === 0
      ? 'No specific techniques mentioned.'
      : data.techniques
          .map(
            (t) =>
              `- **${t.name}**: ${t.description}` +
              (t.implementation ? ` Implementation: ${t.implementation}` : '') +
              (t.when_to_use ? ` When to use: ${t.when_to_use}` : ''),
          )
          .join('\n');

  const frameworksText =
    data.decision_frameworks.length === 0
      ? 'No decision frameworks provided.'
      : data.decision_frameworks
          .map(
            (f) =>
              `- **${f.name}**: ${f.description} Options: ${JSON.stringify(f.options)}` +
              (f.recommendation ? ` Rec: ${f.recommendation}` : ''),
          )
          .join('\n');

  const mistakesText =
    data.common_mistakes.length === 0
      ? 'No common mistakes identified.'
      : data.common_mistakes
          .map(
            (m) =>
              `- **${m.mistake}**` +
              (m.consequence ? ` -> ${m.consequence}` : '') +
              (m.fix ? ` Fix: ${m.fix}` : ''),
          )
          .join('\n');

  const toolsText =
    data.tools.length === 0
      ? 'No specific tools were mentioned.'
      : data.tools
          .map((t) => {
            const alternatives = joinJsonArray(t.alternatives, ', ');
            return (
              `- **${t.tool_name}**` +
              (t.purpose ? `: ${t.purpose}` : '') +
              ` [${t.is_required ? 'Required' : 'Optional'}]` +
              (alternatives ? ` Alternatives: ${alternatives}` : '')
            );
          })
          .join('\n');

  const metricsText =
    data.metrics.length === 0
      ? 'No metrics were extracted from the source.'
      : data.metrics
          .map(
            (m) =>
              `- **${m.metric_name}**: ${m.value}` +
              (m.citation ? ` — "${m.citation}"` : '') +
              ` [${m.verified ? 'Verified' : 'Unverified'}]`,
          )
          .join('\n');

  const assumptionsText =
    data.assumptions.length === 0
      ? 'No assumptions were flagged during extraction.'
      : data.assumptions
          .map(
            (a) =>
              `- [${(a.risk_level || 'unknown').toUpperCase()}] ${a.statement}` +
              (a.your_context ? ` — Context: ${a.your_context}` : ''),
          )
          .join('\n');

  const prerequisitesText = joinJsonArray(data.prerequisites, ', ') ?? 'None specified';

  return `You are a Business Gap Analysis Agent. Evaluate this executable process against practical viability.

## Process: ${data.name}

**Category:** ${data.category}
**Goal:** ${data.goal}
**Depth Score:** ${data.depth_score}
**Expected Outcome:** ${data.expected_outcome || 'Not specified'}
**Prerequisites:** ${prerequisitesText}

## Process Steps

${stepsText}

## Techniques

${techniquesText}

## Decision Frameworks

${frameworksText}

## Common Mistakes

${mistakesText}

## Tools Required

${toolsText}

## Claimed Metrics

${metricsText}

## Assumptions Already Identified

${assumptionsText}

## Gap Severity Scoring Rubric

| Score | Level | Definition |
|-------|-------|------------|
| 5 | Blocking | Cannot proceed without resolving |
| 4 | Critical | Can start but will fail at this step |
| 3 | Degrading | Significantly impaired execution |
| 2 | Suboptimal | Reduces quality but doesn't block |
| 1 | Cosmetic | Minimal impact |

## Gap Researchability Scoring

| Level | Definition |
|-------|------------|
| high | Specific, well-documented; high confidence research |
| medium | Addressable via multiple sources |
| low | Niche or context-dependent |
| experiment_only | Cannot research; must test |

## Gap Type Taxonomy (3 buckets — classify EVERY gap)

| gap_type | Definition | Extra required fields |
|----------|------------|----------------------|
| assumption | The source was silent; executing requires inferring something | — |
| open_question | Only an SME or the original creator can answer | — |
| withheld | The source DELIBERATELY withheld, hid, or gatekept it | withheld_types, impact, recommendation, evidence_quote, evidence_timestamp |

Withheld detection matters because remediation differs: a forgotten detail can be researched; a deliberately gatekept "special sauce" usually cannot be recovered from this source at all.

**withheld_types** (array — combinations occur):
- verbal_withhold — creator states they won't share it ("I can't reveal our exact...")
- visual_redaction — hidden/blurred/cut on screen
- undemonstrated_claim — result shown or claimed, method never demonstrated
- pointer_to_paid — directed to a course/community/paywall for the real content

**impact:** blocking (process cannot be completed without it) | degraded (completable but weaker/slower) | cosmetic (nice-to-have)

**recommendation:** seek_elsewhere (impact=blocking) | treat_as_incomplete (impact=degraded) | safe_to_skip (impact=cosmetic)

For withheld gaps, evidence_quote MUST be a verbatim quote (<=100 chars) from the transcript excerpts below proving the withholding, and evidence_timestamp its MM:SS position. If you cannot cite evidence, classify as open_question instead.
${data.transcript_excerpts ? `\n## Transcript Excerpts (evidence for withheld detection)\n\n${data.transcript_excerpts}\n` : ''}
Identify all gaps in this process. For each gap, specify: stage (which step or aspect), description (max 500 chars), severity (1-5), researchability (high/medium/low/experiment_only), gap_type (assumption/open_question/withheld), the withheld fields when gap_type=withheld, and dependencies (0-based indices of other gaps this depends on). Also provide a completeness_score (0.0-1.0) rating the overall readiness of this process for execution.

${JSON_ONLY_HEADER}
{"gaps": [{"stage": "", "description": "", "severity": 5, "researchability": "high", "gap_type": "withheld", "withheld_types": ["verbal_withhold"], "impact": "blocking", "recommendation": "seek_elsewhere", "evidence_quote": "", "evidence_timestamp": "12:34", "dependencies": []}], "completeness_score": 0.35, "analysis_notes": ""}

(For assumption/open_question gaps, omit the withheld-only fields.)`;
}

// ---------------------------------------------------------------------------
// Transcript excerpt slicing (evidence for withheld detection)
// ---------------------------------------------------------------------------

const EXCERPT_WINDOW_SECONDS = 45;
const EXCERPT_MAX_CHARS = 8000;

/**
 * Slice the transcript around each step's citation timestamp so ANALYZE can
 * see the raw wording (gatekeeping shows up in phrasing the extraction
 * summary loses — "I won't share the exact...", "link in my paid course").
 */
export function sliceTranscriptExcerpts(
  segments: { startSec: number; endSec: number; text: string }[],
  citationStarts: (number | null)[],
): string | null {
  const anchors = citationStarts.filter((s): s is number => s !== null);
  if (anchors.length === 0 || segments.length === 0) return null;

  // Merge overlapping ±window ranges
  const ranges = anchors
    .map((s) => ({ from: Math.max(0, s - EXCERPT_WINDOW_SECONDS), to: s + EXCERPT_WINDOW_SECONDS }))
    .sort((a, b) => a.from - b.from)
    .reduce<{ from: number; to: number }[]>((acc, r) => {
      const last = acc[acc.length - 1];
      if (last && r.from <= last.to) last.to = Math.max(last.to, r.to);
      else acc.push({ ...r });
      return acc;
    }, []);

  const parts: string[] = [];
  let total = 0;
  for (const range of ranges) {
    const text = segments
      .filter((seg) => seg.startSec >= range.from && seg.startSec <= range.to)
      .map((seg) => seg.text)
      .join(' ');
    if (!text) continue;
    const mm = Math.floor(range.from / 60);
    const ss = Math.floor(range.from % 60);
    const chunk = `[~${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}] ${text}`;
    if (total + chunk.length > EXCERPT_MAX_CHARS) break;
    parts.push(chunk);
    total += chunk.length;
  }
  return parts.length > 0 ? parts.join('\n\n') : null;
}

// ---------------------------------------------------------------------------
// DB wrapper
// ---------------------------------------------------------------------------

export async function buildAnalyzePrompt(processId: string): Promise<string> {
  const [process] = await db
    .select()
    .from(processes)
    .where(eq(processes.id, processId))
    .limit(1);

  const found = requireFound(
    process,
    `ANALYZE prompt: process ${processId} not found`,
  );

  const [steps, techniqueRows, frameworkRows, mistakeRows, toolRows, metricRows, assumptionRows, [sourceDoc]] =
    await Promise.all([
      db
        .select()
        .from(processSteps)
        .where(eq(processSteps.processId, processId))
        .orderBy(asc(processSteps.stepNumber)),
      db.select().from(techniques).where(eq(techniques.processId, processId)),
      db
        .select()
        .from(decisionFrameworks)
        .where(eq(decisionFrameworks.processId, processId)),
      db
        .select()
        .from(commonMistakes)
        .where(eq(commonMistakes.processId, processId)),
      db.select().from(processTools).where(eq(processTools.processId, processId)),
      db.select().from(processMetrics).where(eq(processMetrics.processId, processId)),
      db
        .select()
        .from(processAssumptions)
        .where(eq(processAssumptions.processId, processId)),
      db
        .select({
          rawContent: sourceDocuments.rawContent,
          contentFormat: sourceDocuments.contentFormat,
        })
        .from(sourceDocuments)
        .where(eq(sourceDocuments.submissionId, found.submissionId))
        .orderBy(desc(sourceDocuments.createdAt))
        .limit(1),
    ]);

  let transcriptExcerpts: string | null = null;
  if (sourceDoc?.rawContent) {
    const segments = parseTranscript(sourceDoc.rawContent, sourceDoc.contentFormat);
    transcriptExcerpts = sliceTranscriptExcerpts(
      segments,
      steps.map((s) => timestampToSeconds(s.citationTimestampStart)),
    );
  }

  return formatAnalyzePrompt({
    transcript_excerpts: transcriptExcerpts,
    name: found.name,
    category: found.category,
    goal: found.goal,
    depth_score: found.depthScore,
    expected_outcome: found.expectedOutcome,
    prerequisites: found.prerequisites,
    steps: steps.map((s) => ({
      step_number: s.stepNumber,
      title: s.title,
      instruction: s.instruction,
      tips: s.tips,
      gotchas: s.gotchas,
      expected_duration: s.expectedDuration,
      confidence: s.confidence,
    })),
    techniques: techniqueRows.map((t) => ({
      name: t.name,
      description: t.description,
      implementation: t.implementation,
      when_to_use: t.whenToUse,
    })),
    decision_frameworks: frameworkRows.map((f) => ({
      name: f.name,
      description: f.description,
      options: f.options,
      recommendation: f.recommendation,
    })),
    common_mistakes: mistakeRows.map((m) => ({
      mistake: m.mistake,
      consequence: m.consequence,
      fix: m.fix,
    })),
    tools: toolRows.map((t) => ({
      tool_name: t.toolName,
      purpose: t.purpose,
      is_required: t.isRequired,
      alternatives: t.alternatives,
    })),
    metrics: metricRows.map((m) => ({
      metric_name: m.metricName,
      value: m.value,
      citation: m.citation,
      verified: m.verified,
    })),
    assumptions: assumptionRows.map((a) => ({
      statement: a.statement,
      risk_level: a.riskLevel,
      your_context: a.yourContext,
    })),
  });
}
