# Stage 7: DIAGNOSE — Diagnosis Agent

## Purpose

Figure out *why* results are what they are, determine what to change, and decide whether to continue or stop. **This agent produces Change Requests and Gap Addendums but does NOT directly modify any other agent's artifacts.**

## Inputs

- The Performance Report (from Stage 6)
- The Execution Playbook (what was supposed to happen)
- The Execution Log (what actually happened)
- Historical data from ALL previous iterations (for trend and regression detection)

## Responsibilities

- Classify the outcome: **working**, **partially working**, **not working**, **insufficient data**
- For underperforming steps, hypothesize root causes:
  - Wrong audience?
  - Wrong message/offer?
  - Wrong channel?
  - Right idea, bad execution?
  - Timing issue?
  - The idea itself is flawed?
- Prioritize hypotheses by testability (which can we test cheaply and quickly?)
- Generate specific adjustment recommendations as a **Change Request** (sent to Stage 4)
- If new gaps are discovered, produce a **Gap Addendum** (sent to Stage 2)
- **Detect regression:** Compare current iteration against ALL previous iterations. If current is worse than iteration N-2 or earlier, flag `regression_detected`.
- **Detect oscillation:** If the system alternated between two approaches for 3+ iterations, flag `oscillation_detected`.
- **Enforce single-variable discipline:** Each Change Request contains at most 1 major change. Additional changes are queued for future iterations.

## Recommendation Types

| Recommendation | When to Use | What Happens Next |
|----------------|-------------|-------------------|
| **Tweak** | Metrics are close to threshold; small adjustments likely sufficient | Change Request with 1 modification → Stage 4 creates new playbook version |
| **Pivot** | Core approach isn't working; need to change audience, channel, or offer | Change Request with 1 major strategic shift → Stage 4 creates new playbook version |
| **Research** | Diagnosis reveals a new gap not covered by existing research | Gap Addendum → Stage 2 updates Gap Report → Stage 3 researches |
| **Abandon** | Pre-committed abandon criteria have been met | Loop halts → Final Diagnosis Report → human decision |

## Pre-Committed Abandon Criteria

These are set BEFORE the first iteration begins and CANNOT be modified mid-experiment without explicit human approval and documented justification. This prevents sunk-cost rationalization.

| Criterion | Default Threshold | Evaluated When |
|-----------|-------------------|----------------|
| **Maximum iterations** | 5 full cycles | After each cycle |
| **Maximum total spend** | Per-idea budget cap (set at ingestion) | After each execution |
| **Maximum wall-clock time** | Per-idea time budget (set at ingestion) | Continuously |
| **Zero signal after MVT** | 0 positive responses with adequate sample size | After first cycle |
| **Declining trend** | Performance decreases for 3 consecutive iterations | After iteration 3+ |
| **Core assumption falsified** | MVT success threshold missed by >3x (e.g., expected 5%, got <1.5%) | After MVT evaluation |

### When ANY Abandon Criterion Is Met

1. System **halts** the iteration loop immediately
2. Diagnosis Agent produces a **Final Diagnosis Report** with full retrospective
3. Human is presented with:
   - The diagnosis and key learnings
   - Total spend and time invested
   - Binary choice: **abandon** or **extend** (extend requires new thresholds and documented justification)

## Output

A **Diagnosis Report** with ranked recommendations, Change Requests for Stage 4, and optional Gap Addendums for Stage 2.

### Diagnosis Report Schema

```typescript
interface DiagnosisReport {
  id: string;                          // UUID
  performance_report_id: string;      // FK → PerformanceReport.id
  iteration_number: number;
  classification: "working" | "partial" | "not_working" | "insufficient_data";
  regression_detected: boolean;
  regression_vs_iteration: number | null;
  hypotheses: Array<{
    id: string;
    description: string;
    confidence: number;                // 0.0–1.0
    test_cost_usd: number;
    test_time_hours: number;
    evidence_for: string[];
    evidence_against: string[];
  }>;
  recommendation: "tweak" | "pivot" | "research" | "abandon";
  abandon_criteria_triggered: string | null;
  change_request: {
    changes: Array<{
      step_id: string | null;
      change_type: "modify" | "add" | "remove" | "reorder";
      description: string;
      rationale: string;
    }>;
  } | null;
  gap_addendum: Array<{
    stage: string;
    description: string;
    severity: 1 | 2 | 3 | 4 | 5;
    researchability: "high" | "medium" | "low" | "experiment_only";
  }> | null;
  is_final: boolean;                   // true if abandon criteria triggered
}
```

## Failure Modes

| Failure | Detection | Response |
|---------|-----------|----------|
| Insufficient data for diagnosis | Performance Report classified as `insufficient_data` | Return `extend_observation` — do NOT recommend changes based on noise |
| Oscillation detected | System alternated between two approaches for 3+ iterations | Flag `oscillation_detected`. Halt loop. Human chooses: commit to A, commit to B, or try C |
| Too many changes recommended | >1 major change in Change Request | Violates single-variable discipline. Include only top-ranked change. Queue rest for future iterations. |
| All hypotheses are low confidence | No hypothesis above 0.4 confidence | Flag as `uncertain_diagnosis`. Recommend smallest, cheapest test to gather more signal. |

## State Transition

- **Enters from:** `06-MONITOR` (when Performance Report is generated)
- **Exits to:** `04-SYNTHESIZE` (tweak/pivot — sends Change Request, after human approves continuation)
- **Exits to:** `02-ANALYZE` (research — sends Gap Addendum)
- **Exits to:** `ABANDONED` (abandon criteria triggered, human confirms)
- **Exits to:** `SUCCEEDED` (working classification, human confirms)

## Regression Detection Logic

```
for each metric in current_performance_report:
  for each prior_iteration in all_previous_iterations:
    if current.metric < prior.metric by >10%:
      flag regression_detected = true
      regression_vs_iteration = prior.iteration_number
      break
```

If regression is detected, the Diagnosis Report includes:
- Which iteration was better
- What changed between that playbook version and the current one
- Recommendation options: revert, try different change, or abandon
