/**
 * Phase 03 — RESEARCH prompt builder.
 *
 * Ported from the deployed n8n "Build Research Prompt" Code node in
 * web/scripts/fix-research-workflow.mjs (workflow e13e49333df447a9b9d5),
 * which supersedes the original in create-pipeline-workflows.mjs:
 *   - gaps capped at top 15 by severity (Claude output-token exhaustion fix)
 *   - 1-3 sources per gap instead of 2-5, shorter excerpts (300 chars) and
 *     synthesis notes (200 chars)
 *   - time_spent_seconds dropped from the dossier contract
 * prompts/03-research.md is an export of the fixed deployed prompt.
 */
import { and, asc, desc, eq, ne } from 'drizzle-orm';
import { db } from '@/lib/db/connection';
import { gapReports, gaps, processes, submissions } from '@/lib/db/schema';
import { requireFound } from './shared';

/**
 * Max researchable gaps per RESEARCH call (top-N by severity). Matches the
 * LIMIT in the deployed Fetch Researchable Gaps node.
 */
export const RESEARCH_GAP_CAP = 15;

// ---------------------------------------------------------------------------
// Plain data shapes
// ---------------------------------------------------------------------------

export interface ResearchGapData {
  id: string;
  stage: string;
  description: string;
  severity: number;
  researchability: string;
}

export interface ResearchPromptData {
  url: string;
  gaps: ResearchGapData[];
}

// ---------------------------------------------------------------------------
// Pure formatting
// ---------------------------------------------------------------------------

export function formatResearchPrompt(data: ResearchPromptData): string {
  const cappedGaps = data.gaps.slice(0, RESEARCH_GAP_CAP);
  if (cappedGaps.length === 0) {
    throw new Error('No researchable gaps found for this submission');
  }

  const url = data.url || 'unknown';
  const gapsList = cappedGaps
    .map(
      (g, i) =>
        `${i + 1}. [Gap ID: ${g.id}] Stage: ${g.stage} | Severity: ${g.severity}/5 | Researchability: ${g.researchability}\n   Description: ${g.description}`,
    )
    .join('\n\n');

  return `You are a Research Agent for an autonomous business idea testing pipeline. Your job is to find credible sources that address specific knowledge gaps.

## Source URL
${url}

## Knowledge Gaps to Research (${cappedGaps.length} gaps, prioritized by severity)

${gapsList}

## Instructions

For EACH gap listed above, search the web and find 1-3 credible sources. Focus on quality over quantity. Evaluate each source:

Credibility dimensions (each 0-1):
- verifiable_outcomes: Does it cite specific, verifiable results?
- practitioner_indicators: Is the author a practitioner?
- cross_source_corroboration: Confirmed by multiple sources?
- recency: How recent?
- engagement_quality: Quality of discussion?

gap_coverage: "full" | "partial" | "tangential" | "none"

## CRITICAL: Output Format

Return ONLY valid JSON, no markdown fences, no extra text:
{
  "dossiers": [
    {
      "gap_id": "<exact uuid from above>",
      "sources": [
        {
          "url": "https://...",
          "creator": "Author name",
          "platform": "youtube|reddit|blog|forum|other",
          "relevant_excerpt": "Key excerpt (max 300 chars)",
          "credibility_score": 0.8,
          "credibility_breakdown": {
            "verifiable_outcomes": 0.8,
            "practitioner_indicators": 0.7,
            "cross_source_corroboration": 0.9,
            "recency": 0.6,
            "engagement_quality": 0.7
          },
          "gap_coverage": "partial"
        }
      ],
      "conflicts": [],
      "synthesis_notes": "Brief summary (max 200 chars)",
      "overall_coverage": "full|partial|minimal|none"
    }
  ]
}

IMPORTANT: Keep excerpts and notes SHORT. Return ONLY the JSON object.`;
}

// ---------------------------------------------------------------------------
// DB wrapper
// ---------------------------------------------------------------------------

export async function buildResearchPrompt(submissionId: string): Promise<string> {
  const [submission] = await db
    .select()
    .from(submissions)
    .where(eq(submissions.id, submissionId))
    .limit(1);

  const found = requireFound(
    submission,
    `RESEARCH prompt: submission ${submissionId} not found`,
  );

  // Top open, researchable gaps by severity — mirrors the deployed
  // "Fetch Researchable Gaps" node (ORDER BY severity DESC, researchability
  // ASC LIMIT 15; researchability ASC sorts by enum order: high first).
  const gapRows = await db
    .select({
      id: gaps.id,
      stage: gaps.stage,
      description: gaps.description,
      severity: gaps.severity,
      researchability: gaps.researchability,
    })
    .from(gaps)
    .innerJoin(gapReports, eq(gaps.gapReportId, gapReports.id))
    .innerJoin(processes, eq(gapReports.processId, processes.id))
    .where(
      and(
        eq(processes.submissionId, submissionId),
        eq(gaps.status, 'open'),
        ne(gaps.researchability, 'experiment_only'),
      ),
    )
    .orderBy(desc(gaps.severity), asc(gaps.researchability))
    .limit(RESEARCH_GAP_CAP);

  if (gapRows.length === 0) {
    throw new Error(
      `RESEARCH prompt: no researchable gaps found for submission ${submissionId}`,
    );
  }

  return formatResearchPrompt({ url: found.url, gaps: gapRows });
}
