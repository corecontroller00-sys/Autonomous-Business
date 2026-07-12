/**
 * Phase 04 — SYNTHESIZE prompt builder.
 *
 * Ported from the deployed n8n "Build Synthesis Prompt" Code node created by
 * web/scripts/create-pipeline-workflows.mjs (workflow b3fb8dbf29354ee1aab8)
 * with the fix from web/scripts/fix-synthesize-prompt.mjs applied:
 *   - data_handling contract is "none|public_only|pii_involved" (the original
 *     template said "none|anonymize|encrypt|delete_after", which did not match
 *     the Zod callback schema).
 * prompts/04-synthesize.md is an export of the fixed deployed prompt.
 */
import { and, asc, eq, inArray } from 'drizzle-orm';
import { db } from '@/lib/db/connection';
import {
  gapLibraryMatches,
  gapReports,
  gaps,
  libraryProcesses,
  processes,
  processSteps,
  processTools,
  researchDossiers,
  submissions,
} from '@/lib/db/schema';
import type { ContentSnapshot } from '@/lib/library/snapshot';
import { JSON_ONLY_HEADER, requireFound } from './shared';

// ---------------------------------------------------------------------------
// Plain data shapes
// ---------------------------------------------------------------------------

export interface SynthesizeProcessData {
  name: string;
  category: string;
  goal: string;
  depth_score: string | number;
  steps: { title: string; instruction: string }[];
  tools: { tool_name: string; purpose: string | null; is_required: boolean }[];
  gaps: { stage: string; description: string; severity: number; status: string }[];
}

export interface SynthesizeResearchData {
  gap_id: string;
  synthesis_notes: string | null;
  overall_coverage: string | null;
}

export interface SynthesizeLibraryMatchData {
  library_process_id: string;
  name: string;
  goal: string;
  business_function: string;
  /** The gap this library process was accepted to fill. */
  gap_description: string;
  steps: { step_number: number; title: string; instruction: string }[];
}

export interface SynthesizePromptData {
  url: string;
  processes: SynthesizeProcessData[];
  research: SynthesizeResearchData[];
  /** Accepted gap→library matches (M6); optional for backward compatibility. */
  library_matches?: SynthesizeLibraryMatchData[];
}

// ---------------------------------------------------------------------------
// Pure formatting
// ---------------------------------------------------------------------------

export function formatSynthesizePrompt(data: SynthesizePromptData): string {
  const url = data.url || 'unknown';

  const processesText = data.processes
    .map((p, i) => {
      const stepsText = (p.steps || [])
        .map((s, si) => `  ${si + 1}. ${s.title}: ${s.instruction}`)
        .join('\n');
      const toolsText = (p.tools || [])
        .map(
          (t) =>
            `  - ${t.tool_name} (${t.purpose})${t.is_required ? ' [Required]' : ''}`,
        )
        .join('\n');
      const gapsText = (p.gaps || [])
        .map(
          (g) =>
            `  - [${g.severity}/5] ${g.stage}: ${g.description} (${g.status})`,
        )
        .join('\n');
      return (
        `### Process ${i + 1}: ${p.name}\n` +
        `Category: ${p.category} | Goal: ${p.goal} | Depth: ${p.depth_score}\n\n` +
        `Steps:\n${stepsText || '  None'}\n\n` +
        `Tools:\n${toolsText || '  None'}\n\n` +
        `Gaps:\n${gapsText || '  None'}`
      );
    })
    .join('\n\n');

  const researchText = data.research
    .map(
      (r) =>
        `- Gap ${r.gap_id}: Coverage=${r.overall_coverage} | Notes: ${r.synthesis_notes || 'N/A'}`,
    )
    .join('\n');

  const libraryMatches = data.library_matches ?? [];
  const libraryText = libraryMatches
    .map((m) => {
      const stepsText = (m.steps || [])
        .map(
          (s) =>
            `  ${s.step_number}. ${s.title}: ${(s.instruction || '').slice(0, 300)}`,
        )
        .join('\n');
      return (
        `### Library Process: ${m.name}\n` +
        `library_process_id: ${m.library_process_id}\n` +
        `Function: ${m.business_function} | Goal: ${m.goal}\n` +
        `Fills gap: ${m.gap_description}\n\n` +
        `Steps:\n${stepsText || '  None'}`
      );
    })
    .join('\n\n');

  const librarySection =
    libraryMatches.length > 0
      ? `\n## PROVEN LIBRARY PROCESSES (fill the matching gaps with these — do NOT re-research them)\n\n${libraryText}\n`
      : '';

  return `You are a Synthesis Agent for an autonomous business idea testing pipeline. Your job is to create a concrete execution playbook from processes, gap analysis, and research findings.

## Source URL
${url}

## Extracted Processes

${processesText || 'No processes available.'}

## Research Findings

${researchText || 'No research data available.'}
${librarySection}
## Instructions

Create an execution playbook that:
1. Defines concrete, ordered steps to test this business idea
2. Each step must specify tools required, automation tier (full/semi/manual), success criteria, estimated cost, estimated hours, fallback plan, dependencies, and data handling
3. Design a Minimum Viable Test (MVT) — the smallest, cheapest experiment to validate the core assumption
4. Set budget and time constraints
5. Define clear abandon criteria
6. Tag EVERY playbook step with an origin object: {"type": "source_video"|"library"|"research"|"synthesized", "library_process_id": "<uuid of the library process it came from, or null>"}. Steps derived from a PROVEN LIBRARY PROCESS above use type "library" and that process's library_process_id; steps from the extracted source use "source_video"; steps grounded in research findings use "research"; steps you invented use "synthesized" (library_process_id is null for all non-library steps).

For automation_tier:
- "full": Can be completely automated by n8n/code
- "semi": Requires some human input but mostly automated
- "manual": Must be done by a human

## Output Format

${JSON_ONLY_HEADER}
{
  "playbook": {
    "steps": [
      {
        "step_number": 1,
        "action": "Specific action description",
        "tools_required": ["tool1", "tool2"],
        "automation_tier": "full|semi|manual",
        "success_criteria": "Measurable criterion",
        "estimated_cost_usd": 0,
        "estimated_hours": 2,
        "fallback": "What to do if this step fails",
        "dependencies": [],
        "data_handling": "none|public_only|pii_involved",
        "origin": {"type": "source_video|library|research|synthesized", "library_process_id": null}
      }
    ],
    "mvt": {
      "core_assumption": "The main hypothesis being tested",
      "test_type": "landing_page|survey|ad_test|prototype|outreach|other",
      "success_threshold": "e.g., 5% conversion rate",
      "failure_threshold": "e.g., <1% conversion rate",
      "estimated_cost_usd": 50,
      "estimated_hours": 10,
      "mvt_score": 7,
      "step_numbers": [1, 2]
    },
    "budget_cap_usd": 200,
    "time_budget_days": 14,
    "abandon_criteria": {
      "max_iterations": 3,
      "max_total_spend_usd": 500,
      "max_wall_clock_days": 30,
      "zero_signal_after_mvt": true,
      "declining_trend_iterations": 3,
      "core_assumption_miss_multiplier": 3
    }
  }
}`;
}

// ---------------------------------------------------------------------------
// DB wrapper
// ---------------------------------------------------------------------------

export async function buildSynthesizePrompt(submissionId: string): Promise<string> {
  const [submission] = await db
    .select()
    .from(submissions)
    .where(eq(submissions.id, submissionId))
    .limit(1);

  const found = requireFound(
    submission,
    `SYNTHESIZE prompt: submission ${submissionId} not found`,
  );

  const processRows = await db
    .select()
    .from(processes)
    .where(eq(processes.submissionId, submissionId))
    .orderBy(asc(processes.processNumber));

  const processIds = processRows.map((p) => p.id);

  const [stepRows, toolRows, gapRows, dossierRows] =
    processIds.length === 0
      ? [[], [], [], []]
      : await Promise.all([
          db
            .select()
            .from(processSteps)
            .where(inArray(processSteps.processId, processIds))
            .orderBy(asc(processSteps.stepNumber)),
          db
            .select()
            .from(processTools)
            .where(inArray(processTools.processId, processIds)),
          db
            .select({
              processId: gapReports.processId,
              stage: gaps.stage,
              description: gaps.description,
              severity: gaps.severity,
              status: gaps.status,
            })
            .from(gaps)
            .innerJoin(gapReports, eq(gaps.gapReportId, gapReports.id))
            .where(inArray(gapReports.processId, processIds)),
          db
            .select({
              gap_id: researchDossiers.gapId,
              synthesis_notes: researchDossiers.synthesisNotes,
              overall_coverage: researchDossiers.overallCoverage,
            })
            .from(researchDossiers)
            .innerJoin(gaps, eq(researchDossiers.gapId, gaps.id))
            .innerJoin(gapReports, eq(gaps.gapReportId, gapReports.id))
            .where(inArray(gapReports.processId, processIds)),
        ]);

  const processData: SynthesizeProcessData[] = processRows.map((p) => ({
    name: p.name,
    category: p.category,
    goal: p.goal,
    depth_score: p.depthScore,
    steps: stepRows
      .filter((s) => s.processId === p.id)
      .map((s) => ({ title: s.title, instruction: s.instruction })),
    tools: toolRows
      .filter((t) => t.processId === p.id)
      .map((t) => ({
        tool_name: t.toolName,
        purpose: t.purpose,
        is_required: t.isRequired,
      })),
    gaps: gapRows
      .filter((g) => g.processId === p.id)
      .map((g) => ({
        stage: g.stage,
        description: g.description,
        severity: g.severity,
        status: g.status,
      })),
  }));

  // M6: accepted gap→library matches for this submission (proven library
  // processes that should fill their matched gaps instead of re-research).
  const matchRows =
    processIds.length === 0
      ? []
      : await db
          .select({
            libraryProcessId: libraryProcesses.id,
            name: libraryProcesses.name,
            goal: libraryProcesses.goal,
            businessFunction: libraryProcesses.businessFunction,
            contentSnapshot: libraryProcesses.contentSnapshot,
            gapDescription: gaps.description,
          })
          .from(gapLibraryMatches)
          .innerJoin(gaps, eq(gapLibraryMatches.gapId, gaps.id))
          .innerJoin(gapReports, eq(gaps.gapReportId, gapReports.id))
          .innerJoin(
            libraryProcesses,
            eq(gapLibraryMatches.libraryProcessId, libraryProcesses.id),
          )
          .where(
            and(
              inArray(gapReports.processId, processIds),
              eq(gapLibraryMatches.status, 'accepted'),
            ),
          );

  const libraryMatchData: SynthesizeLibraryMatchData[] = matchRows.map((m) => {
    const snapshot = m.contentSnapshot as Partial<ContentSnapshot> | null;
    const steps = Array.isArray(snapshot?.steps)
      ? snapshot.steps.map((s) => ({
          step_number: s.step_number,
          title: s.title,
          instruction: s.instruction,
        }))
      : [];
    return {
      library_process_id: m.libraryProcessId,
      name: m.name,
      goal: m.goal,
      business_function: m.businessFunction,
      gap_description: m.gapDescription,
      steps,
    };
  });

  return formatSynthesizePrompt({
    url: found.url,
    processes: processData,
    research: dossierRows,
    library_matches: libraryMatchData,
  });
}
