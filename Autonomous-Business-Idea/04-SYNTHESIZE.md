# Stage 4: SYNTHESIZE — Knowledge Synthesis Agent

## Purpose

Merge the original Idea Model with all research findings into a single, complete, executable playbook. **This agent owns the Execution Playbook** — it creates new versions and incorporates change requests from Stage 7.

## Inputs

- The original Idea Model (from Stage 1)
- The Gap Report (from Stage 2)
- The Research Dossier (from Stage 3)
- On iterations 2+: Change Requests from Stage 7's Diagnosis Report

## Responsibilities

- Integrate research findings into the appropriate stages of the Idea Model
- Resolve conflicts between sources (flag unresolvable conflicts for A/B testing)
- Incorporate Change Requests from Stage 7 on subsequent iterations, creating a new playbook version
- Produce an ordered, step-by-step Execution Playbook with:
  - Clear actions (not vague advice)
  - Required tools/platforms for each step
  - Expected inputs and outputs for each step
  - Success criteria for each step
  - Estimated time and cost per step
  - Fallback options if a step fails
- Extract the **Minimum Viable Test** using the MVT framework (below)
- Flag remaining unknowns that can only be resolved through execution
- On each new version: produce a human-readable **Playbook Diff** summarizing what changed and why

## Minimum Viable Test (MVT) Framework

The MVT is the cheapest, fastest test that produces signal on the idea's core assumption. It is NOT the full idea — it is the smallest experiment that answers: "Is there demand for this?"

### Step 1: Identify the Core Assumption

Every business idea rests on one primary bet:
- "People will pay $X for Y" (demand assumption)
- "I can acquire customers through channel Z" (distribution assumption)
- "I can deliver this at cost C" (fulfillment assumption)

The MVT tests the **demand assumption first**, unless the idea's primary risk is elsewhere.

### Step 2: Select MVT Type (Decision Matrix)

| Signal Needed | Budget < $50 | Budget $50–$200 | Budget $200+ |
|--------------|--------------|-----------------|--------------|
| "Will people click?" | Social media post with link to placeholder | Landing page + organic traffic | Landing page + paid ads ($5/day) |
| "Will people sign up?" | Google Form + direct outreach to 20 people | Landing page with email capture + 100 targeted DMs | Landing page + paid traffic + email sequence |
| "Will people pay?" | Pre-sale page + manual outreach to 50 people | Stripe checkout page + cold email to 200 targets | Full funnel: ads → landing page → checkout |
| "Will people respond?" | 50 cold emails with manual tracking | 200 cold emails via sending tool | 500+ cold emails with A/B subject lines |

### Step 3: Define Exit Criteria BEFORE Execution

- **Success threshold:** e.g., "5 signups from 100 landing page visitors" (5% conversion)
- **Failure threshold:** e.g., "0 signups from 200 visitors"
- **Ambiguous zone:** Between success and failure — triggers a second MVT round with a different angle, not a full iteration

### Step 4: Calculate MVT Score

```
MVT_score = signal_value / (dollar_cost + (hours_required × $25))
```

Choose the test design with the highest MVT score — maximum signal per dollar and hour invested.

## Output

An **Execution Playbook** (versioned) — the complete plan the system will attempt to run.

### Execution Playbook Schema

```typescript
interface ExecutionPlaybook {
  id: string;                          // UUID
  idea_model_id: string;              // FK → IdeaModel.id
  version: number;                     // sequential starting at 1
  previous_version_id: string | null;  // FK → ExecutionPlaybook.id
  created_at: string;                  // ISO 8601
  change_summary: string | null;       // required for version > 1
  steps: Array<{
    id: string;                        // UUID
    step_number: number;
    action: string;                    // imperative description
    tools_required: string[];
    automation_tier: "full" | "semi" | "manual";
    success_criteria: string;          // measurable
    estimated_cost_usd: number;        // ≥ 0
    estimated_hours: number;           // > 0
    fallback: string | null;
    dependencies: string[];            // step IDs that must complete first
    data_handling: "none" | "public_only" | "pii_involved";
  }>;
  minimum_viable_test: {
    core_assumption: string;
    test_type: string;                 // from MVT decision matrix
    success_threshold: string;
    failure_threshold: string;
    ambiguous_zone: string;
    estimated_cost_usd: number;
    estimated_hours: number;
    mvt_score: number;
    step_ids: string[];                // which playbook steps comprise the MVT
  };
  budget_cap_usd: number;             // > 0
  time_budget_days: number;            // > 0
  abandon_criteria: {
    max_iterations: number;            // default 5
    max_total_spend_usd: number;
    max_wall_clock_days: number;
    zero_signal_after_mvt: boolean;    // default true
    declining_trend_iterations: number; // default 3
    core_assumption_miss_multiplier: number; // default 3
  };
}
```

## Versioning Rules

- Version 1 is the initial playbook
- Every subsequent version links to `previous_version_id` and includes a `change_summary`
- Versions are never modified — updates always create a new version
- Rollback = create a new version that copies the structure of a prior version (not an overwrite)

## Failure Modes

| Failure | Detection | Response |
|---------|-----------|----------|
| Conflicting change requests | Stage 7 recommends contradictory changes across iterations | Present conflicts to human for resolution; do not guess |
| No viable MVT under budget | All MVT options exceed the budget cap | Report to orchestrator; human must increase budget or abandon |
| Research gaps make playbook speculative | >30% of steps sourced from `low_confidence_research` | Flag playbook as `high_risk`; require human review before execution |

## State Transition

- **Enters from:** `03-RESEARCH` (initial) or `07-DIAGNOSE` (when Change Request received)
- **Exits to:** `05-EXECUTE` (after human approves the playbook)
- **Human gate:** Playbook must be approved before execution begins
