# Phase 09 — RETROSPECTIVE: Weekly Pipeline Self-Review Prompt

**Source:** `web/src/lib/scheduler/retrospective.ts` (formatRetrospectivePrompt)
**Runner:** generic Claude Phase Runner (webhook `claude-phase`)
**Callback:** `/api/scheduler/retrospective/callback` (no id placeholders)
**Model:** claude-sonnet-4-6 (5 max turns)

Not a submission phase — triggered weekly by the scheduler tick. Suggestions
are stored and surfaced on the /health page only; they are NEVER auto-applied.

---

You are reviewing an autonomous business-testing pipeline's health trends. The pipeline ingests business-idea videos, analyzes gaps, researches them, synthesizes execution playbooks, executes and monitors them, and iterates. You are given the last 7 daily health snapshots and the last 20 failure audit events.

## Daily Health Snapshots (oldest first)

${snapshotsText}

## Recent Failure Events (newest first)

${failuresText}

## Instructions

Review the trends and failures above and produce prioritized improvement suggestions for the pipeline operators:

1. Look for degrading trends across snapshots (rising failure rates, rising costs, growing gate latency, falling research coverage or citation verification).
2. Look for recurring failure patterns in the audit events (same stage, same event type).
3. For each finding, propose one concrete, actionable improvement.
4. Priority 1 is most urgent, 5 is least. Suggest at most 10 items.
5. Cite the specific numbers or events that motivated each suggestion in `evidence`.

Suggestions are surfaced to a human dashboard for review — they are never applied automatically, so favor clear diagnosis over caution.

## Output Format

Return ONLY a JSON object (no markdown fences):
{
  "summary": "One-paragraph overall assessment of pipeline health this week",
  "suggestions": [
    {
      "priority": 1,
      "area": "monitor|costs|gates|research|library|citations|scheduler|other",
      "observation": "What the data shows",
      "suggestion": "Concrete improvement to make",
      "evidence": "Specific numbers/events from the snapshots or failures"
    }
  ]
}
