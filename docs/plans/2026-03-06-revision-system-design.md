# Revision-Based Execution System — Design Document

**Date:** 2026-03-06
**Status:** Approved
**Context:** The current pipeline (INGEST → ANALYZE → RESEARCH → SYNTHESIZE → EXECUTE → MONITOR → DIAGNOSE → ITERATE) has EXECUTE through ITERATE phases that simulate work rather than performing real actions. This design replaces simulation with real n8n workflow execution, versioned revisions, and genuine monitoring.

---

## 1. Entity Model

### Submission
Intake record. Immutable after INGEST completes. Contains original source material and extracted processes.

### Project
The living business entity. Created when a submission's playbook is approved. Owns revisions, budget, monitoring, and iteration history. A submission spawns exactly one project initially, but projects can later incorporate processes from other submissions.

### Process
Reusable n8n workflow component. Faithfully implements what the source taught. Available immediately after extraction. Can be composed across projects.

### Revision
Versioned snapshot of the project's execution plan. Contains:
- n8n workflow JSON (the actual runnable workflow)
- Parameter overrides (audience targeting, pricing, copy variants)
- Budget allocation per step
- Expected metrics and exit criteria
- Link to parent revision (for rollback lineage)

Immutable once created. Rollback = new revision copying an older one's workflow JSON. This matches the versioning rule from 04-SYNTHESIZE.md.

---

## 2. Updated Pipeline

```
INGEST → ANALYZE → RESEARCH → SYNTHESIZE → PLAN REVISION → EXECUTE → MONITOR → DIAGNOSE → ITERATE
                                                ↑                                              │
                                                └──────────────────────────────────────────────┘
```

### PLAN REVISION (new phase between SYNTHESIZE and EXECUTE)
- Takes the approved playbook steps
- Assesses each step's real automation capability via the Tool Registry
- Converts steps into concrete n8n node configurations using Templates + Claude
- Produces a complete n8n workflow JSON stored in `revisions` table
- Creates an approval gate before deployment to n8n

### EXECUTE (redefined)
- Deploys the revision's workflow JSON to n8n via API
- Activates the workflow
- Monitors execution for operational failures (rate limits, auth errors, timeouts)
- Records execution actions with real artifacts (URLs, file paths, API responses)
- Enforces budget authorization before every paid action

### MONITOR → DIAGNOSE → ITERATE loop
- MONITOR runs on a daily schedule, accumulates real data from platform APIs
- DIAGNOSE triggers only after the observation window is met
- ITERATE applies single-variable changes, creating a new revision
- Loop back to PLAN REVISION for the next iteration

---

## 3. Tool Registry

### Static Registry
A configuration table listing available integrations:

| tool_name | n8n_node_type | capabilities | credential_key |
|-----------|---------------|--------------|----------------|
| google_sheets | n8n-nodes-base.googleSheets | create, read, write, append | google_sheets_oauth |
| instantly | n8n-nodes-base.httpRequest | send_campaign, get_analytics | instantly_api_key |
| stripe | n8n-nodes-base.stripe | create_product, create_checkout | stripe_api_key |
| carrd | n8n-nodes-base.httpRequest | create_page, update_page | carrd_api_key |

### Dynamic Credential Discovery
At PLAN REVISION time, check which credentials actually exist in n8n's credential store. Steps requiring missing credentials get flagged as `needs_setup` with instructions for the user.

### Automation Tier Reassessment
The source's `automation_tier` (manual/semi/full) reflects how the *source creator* did it. PLAN REVISION independently assesses what *our system* can automate based on the tool registry. A step marked "manual" in the playbook might become "full" if we have the right tools.

---

## 4. Workflow Construction (Templates + Claude)

### Template Library
n8n workflow fragments for common patterns:
- API polling (check status every N minutes)
- Webhook receiver (listen for callbacks)
- Spreadsheet CRUD (create/read/update/append)
- Email sequence (send, wait, follow-up)
- Landing page deployment (via Carrd/similar API)
- Data transformation (map, filter, aggregate)

### Claude's Role
Given the playbook step, the relevant template, and the tool registry entry, Claude fills in:
- API endpoints and parameters
- n8n expressions for data mapping between nodes
- Error handling branches (retry, fallback, alert)
- Conditional logic specific to the business process

### Output
Complete n8n workflow JSON ready to deploy. Stored in `revisions.workflow_json`.

---

## 5. Budget Authorization (from 05-EXECUTE.md)

Five-step check before every paid action:

1. **step_cost ≤ step_budget** — individual step hasn't exceeded its allocation
2. **cumulative_spend + step_cost ≤ playbook_budget_cap** — project total within cap
3. **global_spend + step_cost ≤ global_pool** — system-wide budget check
4. **automation_tier approval gate** — manual/semi steps need human approval
5. **credential_valid** — verify API key/OAuth token still works

Budget tracking stored per-revision with real-time spend updates from execution logs.

---

## 6. MVT Framework (from 04-SYNTHESIZE.md)

Retained from current SYNTHESIZE implementation. Each playbook defines:
- **Core assumption** — the single belief being tested
- **Test type** — selected from decision matrix (landing page, cold outreach, ad campaign, etc.)
- **Exit criteria** — specific thresholds that determine pass/fail
- **MVT score** — calculated risk/effort/signal rating
- **Abandon criteria** — pre-committed conditions for stopping (max iterations, max spend, max time, zero signal after N days, declining trend, core assumption falsified)

---

## 7. Real Monitoring (from 06-MONITOR.md)

### Daily Schedule Trigger
n8n workflow runs once per day per active project.

### Data Sources (pulled via APIs)
- PostHog / analytics — page views, conversion events, funnel metrics
- Instantly / email platform — open rates, reply rates, bounce rates
- Stripe / payment — revenue, subscription count, churn
- Meta/Google Ads — impressions, clicks, CPA, ROAS
- n8n execution logs — operational health (success/failure rates, durations)

### Minimum Observation Windows (per channel)

| Channel | Minimum Window |
|---------|---------------|
| Cold email | 72 hours |
| Landing page | 7 days |
| Organic content | 14 days |
| Paid ads | 5 days |
| Community outreach | 10 days |

### Slow-Burn Indicators
Tracked across iterations:
- Content compounding (SEO traffic growth rate)
- Relationship warmth (reply depth, referral rate)
- Brand search volume (direct/branded search trends)
- Network effects (viral coefficient, invite rate)
- Objection evolution (shifting from "what is this?" to "how much?")

### Data Sufficiency Classification
`full` | `partial` | `minimal` — determines whether DIAGNOSE can run or needs more data.

DIAGNOSE is held off until the observation window is met AND data sufficiency >= `partial`.

---

## 8. Diagnosis Intelligence (from 07-DIAGNOSE.md)

### Regression Detection
Compare current metrics against ALL prior iterations (not just the previous one). Flag if any metric declined >10% vs any prior peak.

### Oscillation Detection
If the system has alternated between 3+ approaches (e.g., A->B->A->B), flag the pattern and recommend a fundamentally different direction.

### Single-Variable Discipline
Max 1 major change per iteration. DIAGNOSE recommendations categorized as:
- `tweak` — small parameter change (copy, targeting, pricing)
- `pivot` — significant strategy shift (different channel, different audience)
- `research` — need more data before deciding
- `abandon` — pre-committed criteria met, stop testing

### Abandon Criteria Evaluation
Checked every iteration against pre-committed thresholds from SYNTHESIZE.

---

## 9. Deterministic Orchestrator (from 08-ITERATE.md)

### State Machine (not LLM)
The iteration loop is controlled by deterministic logic:

```
iteration_decision(metrics, constraints, history):
  if abandon_criteria_met         → ABANDON
  if max_iterations_reached       → PAUSE_FOR_REVIEW
  if budget_remaining < min_cost  → BUDGET_EXHAUSTED
  if time_budget_expired          → TIME_EXHAUSTED
  if observation_window_not_met   → WAIT
  if data_sufficiency == minimal  → EXTEND_OBSERVATION
  if classification == working    → SCALE (human approval)
  if classification == not_working→ ITERATE (create new revision)
  if classification == ambiguous  → EXTEND_OBSERVATION or ITERATE
  if classification == not_enough → WAIT
```

### Loop Constraints
- Iteration cap (default: 10 per project)
- Budget cap (from playbook)
- Time budget (from playbook)
- Single-variable discipline (enforced)
- Observation window minimums (enforced)
- Circuit breaker: 3 consecutive failures → auto-pause

### Approval Gate Protocol
- Human approval required before: first execution, budget increases, pivots, scaling
- 72-hour timeout on approval gates → auto-pause (not auto-approve)
- Approval includes: what changed, why, expected cost, risk assessment

---

## 10. Concurrency & Error Recovery (from 08-ITERATE.md)

### Concurrency
Max 3 active projects running simultaneously. Shared resource management (API rate limits, budget pool).

### Error Recovery Strategies
- **Partial execution resume** — if a workflow fails mid-run, resume from the last successful step
- **Credential refresh** — auto-retry after OAuth token refresh
- **Rate limit backoff** — exponential backoff with jitter
- **Degraded mode** — if a non-critical step fails, continue with remaining steps and flag for review

---

## 11. PII & Security (from 05-EXECUTE.md)

- `data_handling` field per step: `none` | `public_only` | `pii_involved`
- PII steps get additional approval gates and audit logging
- Scoped credential access — each workflow only gets credentials it needs
- All API keys stored encrypted, never in workflow JSON (use n8n credential references)

---

## 12. Process Reuse

Processes extracted from submissions are stored as reusable n8n workflow fragments. A new project can be bootstrapped by composing existing processes rather than starting from scratch. Process composition requires:
- Compatibility check (input/output schemas match)
- Credential availability check
- Budget estimation for the composed workflow
