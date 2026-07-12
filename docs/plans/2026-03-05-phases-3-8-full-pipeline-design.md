# Phases 3-8: Full Pipeline Design

**Date:** 2026-03-05
**Status:** Approved
**Scope:** Build RESEARCH, SYNTHESIZE, EXECUTE, MONITOR, DIAGNOSE, and ITERATE phases

## Context

Phases 1 (INGEST) and 2 (ANALYZE) are working end-to-end. This design covers the remaining 6 phases to complete the autonomous business idea testing loop.

## Key Architectural Decisions

1. **All-TypeScript** — no LangGraph/Python. The Phase 8 orchestrator is a deterministic state machine in Next.js API routes.
2. **Hybrid entity model** — ANALYZE groups processes by submission into a single gap report. EXECUTE can test individual processes independently based on MVT selection.
3. **n8n remains the async engine** — one workflow per phase, triggered via webhooks, results via callbacks.
4. **Real integrations, env-var gated** — build for real API keys (YouTube, Brave, Webflow, Instantly, Stripe, Meta/Google Ads, PostHog) with graceful degradation when keys aren't configured.
5. **A/B testing via playbook experiments** — parallel playbook variants grouped by experiment, each with independent execution and monitoring.

---

## 1. Data Model

### New Enums

- `playbook_status`: draft, pending_approval, approved, rejected, superseded
- `execution_status`: pending, running, completed, failed, blocked, cancelled
- `action_result`: success, partial, failed, skipped, blocked
- `automation_tier`: full, semi, manual
- `data_handling`: none, public_only, pii_involved
- `gate_type`: playbook_approval, budget_authorization, iteration_continuation, abandon_confirmation, threshold_extension
- `gate_status`: pending, approved, rejected, modified, expired
- `experiment_status`: running, completed, inconclusive
- `coverage_level`: full, partial, tangential, none
- `conflict_resolution`: a_b_test, context_dependent, unresolved
- `diagnosis_classification`: working, partial, not_working, insufficient_data
- `diagnosis_recommendation`: tweak, pivot, research, abandon
- `trend_direction`: up, flat, down, insufficient_data

### Phase 3 — RESEARCH Tables

**research_dossiers**
| Column | Type | Notes |
|--------|------|-------|
| id | uuid PK | |
| gap_id | uuid FK→gaps | |
| status | text | open, researching, completed, failed |
| time_spent_seconds | integer | |
| synthesis_notes | text | max 2000 chars |
| overall_coverage | coverage_level | full/partial/minimal/none |
| created_at | timestamptz | |

**research_sources**
| Column | Type | Notes |
|--------|------|-------|
| id | uuid PK | |
| dossier_id | uuid FK→research_dossiers | |
| url | text | |
| creator | text | |
| platform | text | youtube/reddit/blog/forum/other |
| relevant_excerpt | text | max 1000 chars |
| credibility_score | numeric(3,2) | 0.00-1.00 composite |
| credibility_breakdown | jsonb | {verifiable_outcomes, practitioner_indicators, cross_source_corroboration, recency, engagement_quality} |
| gap_coverage | coverage_level | full/partial/tangential |
| created_at | timestamptz | |

**source_conflicts**
| Column | Type | Notes |
|--------|------|-------|
| id | uuid PK | |
| dossier_id | uuid FK→research_dossiers | |
| source_a_id | uuid FK→research_sources | |
| source_b_id | uuid FK→research_sources | |
| description | text | |
| resolution | conflict_resolution | |

### Phase 4 — SYNTHESIZE Tables

**playbook_experiments**
| Column | Type | Notes |
|--------|------|-------|
| id | uuid PK | |
| submission_id | uuid FK→submissions | |
| iteration_number | integer | |
| test_variable | text | what's being tested |
| hypothesis | text | |
| status | experiment_status | |
| winner_playbook_id | uuid FK→execution_playbooks | nullable |
| created_at | timestamptz | |

**execution_playbooks**
| Column | Type | Notes |
|--------|------|-------|
| id | uuid PK | |
| submission_id | uuid FK→submissions | |
| experiment_id | uuid FK→playbook_experiments | nullable |
| variant_label | text | nullable: "A", "B", "control" |
| variant_diff | text | nullable: what this variant changes |
| version | integer | sequential per submission |
| previous_version_id | uuid FK→self | nullable |
| change_summary | text | required for version > 1 |
| mvt | jsonb | {core_assumption, test_type, success_threshold, failure_threshold, ambiguous_zone, estimated_cost_usd, estimated_hours, mvt_score, step_ids[]} |
| budget_cap_usd | numeric(10,2) | |
| time_budget_days | integer | |
| abandon_criteria | jsonb | {max_iterations, max_total_spend_usd, max_wall_clock_days, zero_signal_after_mvt, declining_trend_iterations, core_assumption_miss_multiplier} |
| status | playbook_status | |
| approved_at | timestamptz | nullable |
| approved_by | text | nullable |
| created_at | timestamptz | |

**playbook_steps**
| Column | Type | Notes |
|--------|------|-------|
| id | uuid PK | |
| playbook_id | uuid FK→execution_playbooks | |
| step_number | integer | ordered |
| action | text | imperative description |
| tools_required | text[] | |
| automation_tier | automation_tier | full/semi/manual |
| success_criteria | text | measurable |
| estimated_cost_usd | numeric(10,2) | |
| estimated_hours | numeric(6,2) | |
| fallback | text | nullable |
| dependencies | uuid[] | step IDs that must complete first |
| data_handling | data_handling | none/public_only/pii_involved |

### Phase 5 — EXECUTE Tables

**execution_logs**
| Column | Type | Notes |
|--------|------|-------|
| id | uuid PK | |
| playbook_id | uuid FK→execution_playbooks | |
| iteration_number | integer | |
| started_at | timestamptz | |
| completed_at | timestamptz | nullable |
| total_spend_usd | numeric(10,2) | sum of action costs |
| cumulative_spend_usd | numeric(10,2) | total across all iterations |
| status | execution_status | |

**execution_actions**
| Column | Type | Notes |
|--------|------|-------|
| id | uuid PK | |
| execution_log_id | uuid FK→execution_logs | |
| step_id | uuid FK→playbook_steps | |
| timestamp | timestamptz | |
| action_taken | text | |
| parameters | jsonb | |
| artifacts | jsonb | [{type, url_or_path, created_at}] |
| result | action_result | success/partial/failed/skipped/blocked |
| error_detail | text | nullable |
| cost_usd | numeric(10,2) | actual cost |
| duration_seconds | integer | |
| pii_handled | boolean | default false |
| budget_authorization_id | uuid FK→budget_authorizations | nullable |

**budget_authorizations**
| Column | Type | Notes |
|--------|------|-------|
| id | uuid PK | |
| playbook_id | uuid FK→execution_playbooks | |
| step_id | uuid FK→playbook_steps | |
| requested_amount_usd | numeric(10,2) | |
| authorized | boolean | nullable until responded |
| authorized_by | text | nullable |
| actual_spend_usd | numeric(10,2) | nullable, filled after execution |
| requested_at | timestamptz | |
| responded_at | timestamptz | nullable |

### Phase 6 — MONITOR Tables

**performance_reports**
| Column | Type | Notes |
|--------|------|-------|
| id | uuid PK | |
| execution_log_id | uuid FK→execution_logs | |
| observation_window | jsonb | {start, end, sufficient} |
| data_completeness | text | full/partial/minimal |
| classification | text | not_enough_data/not_working/ambiguous/working |
| created_at | timestamptz | |

**performance_metrics**
| Column | Type | Notes |
|--------|------|-------|
| id | uuid PK | |
| report_id | uuid FK→performance_reports | |
| metric_name | text | |
| value | numeric | |
| expected_value | numeric | nullable |
| unit | text | percent/count/usd/ratio |
| sample_size | integer | |
| statistically_significant | boolean | |

**qualitative_signals**
| Column | Type | Notes |
|--------|------|-------|
| id | uuid PK | |
| report_id | uuid FK→performance_reports | |
| source | text | email_reply/comment/dm/survey |
| content | text | PII redacted |
| sentiment | text | positive/neutral/negative |
| objection_type | text | nullable |

**slow_burn_indicators**
| Column | Type | Notes |
|--------|------|-------|
| id | uuid PK | |
| report_id | uuid FK→performance_reports | |
| indicator_name | text | |
| current_value | numeric | |
| previous_value | numeric | nullable |
| trend | trend_direction | |

### Phase 7 — DIAGNOSE Tables

**diagnosis_reports**
| Column | Type | Notes |
|--------|------|-------|
| id | uuid PK | |
| performance_report_id | uuid FK→performance_reports | |
| submission_id | uuid FK→submissions | |
| iteration_number | integer | |
| classification | diagnosis_classification | |
| regression_detected | boolean | default false |
| regression_vs_iteration | integer | nullable |
| recommendation | diagnosis_recommendation | |
| abandon_criteria_triggered | text | nullable |
| is_final | boolean | default false |
| created_at | timestamptz | |

**hypotheses**
| Column | Type | Notes |
|--------|------|-------|
| id | uuid PK | |
| diagnosis_id | uuid FK→diagnosis_reports | |
| description | text | |
| confidence | numeric(3,2) | 0.00-1.00 |
| test_cost_usd | numeric(10,2) | |
| test_time_hours | numeric(6,2) | |
| evidence_for | text[] | |
| evidence_against | text[] | |

**change_requests**
| Column | Type | Notes |
|--------|------|-------|
| id | uuid PK | |
| diagnosis_id | uuid FK→diagnosis_reports | |
| changes | jsonb | [{step_id, change_type, description, rationale}] |
| status | text | pending/approved/rejected/modified |
| approved_by | text | nullable |
| responded_at | timestamptz | nullable |

**gap_addendums**
| Column | Type | Notes |
|--------|------|-------|
| id | uuid PK | |
| diagnosis_id | uuid FK→diagnosis_reports | |
| gaps | jsonb | [{stage, description, severity, researchability}] |
| status | text | pending/applied |
| created_at | timestamptz | |

### Phase 8 — ITERATE Tables

**idea_iterations**
| Column | Type | Notes |
|--------|------|-------|
| id | uuid PK | |
| submission_id | uuid FK→submissions | |
| iteration_number | integer | |
| state | text | INGESTED/ANALYZED/RESEARCHED/SYNTHESIZED/EXECUTING/MONITORING/DIAGNOSED/SUCCEEDED/ABANDONED/ERRORED |
| entered_at | timestamptz | |
| exited_at | timestamptz | nullable |
| trigger | text | what caused this transition |
| metadata | jsonb | state snapshot |

**approval_gates**
| Column | Type | Notes |
|--------|------|-------|
| id | uuid PK | |
| submission_id | uuid FK→submissions | |
| gate_type | gate_type | |
| payload | jsonb | {what, why, cost, risk, reversibility, context} |
| status | gate_status | pending/approved/rejected/modified/expired |
| responded_at | timestamptz | nullable |
| response | jsonb | nullable, human's response |
| responded_by | text | nullable |
| expires_at | timestamptz | 72h from creation |
| created_at | timestamptz | |

### Schema Changes to Existing Tables

**gap_reports** — add `submission_id` FK (nullable, backfill from idea_model_id join)
**submissions** — extend `submission_status` enum with: researched, synthesized, executing, monitoring, diagnosed, succeeded, abandoned

---

## 2. API Routes

### Phase 3 — RESEARCH
- `POST /api/submissions/{id}/research` — trigger research
- `POST /api/submissions/{id}/research/callback` — n8n callback
- `GET /api/submissions/{id}/research` — get dossiers

### Phase 4 — SYNTHESIZE
- `POST /api/submissions/{id}/synthesize` — trigger playbook generation
- `POST /api/submissions/{id}/synthesize/callback` — n8n callback
- `GET /api/submissions/{id}/playbooks` — list playbook versions
- `GET /api/playbooks/{id}` — get playbook with steps
- `POST /api/playbooks/{id}/approve` — approve for execution
- `POST /api/playbooks/{id}/reject` — reject with reason

### Phase 5 — EXECUTE
- `POST /api/playbooks/{id}/execute` — start execution
- `POST /api/executions/{id}/callback` — n8n step callback
- `GET /api/executions/{id}` — get execution log
- `POST /api/budget-authorizations/{id}/approve` — approve spend
- `POST /api/budget-authorizations/{id}/deny` — deny spend

### Phase 6 — MONITOR
- `POST /api/executions/{id}/monitor` — trigger monitoring
- `POST /api/executions/{id}/monitor/callback` — n8n callback
- `GET /api/executions/{id}/performance` — get report

### Phase 7 — DIAGNOSE
- `POST /api/executions/{id}/diagnose` — trigger diagnosis
- `POST /api/executions/{id}/diagnose/callback` — n8n callback
- `GET /api/submissions/{id}/diagnosis` — get reports

### Phase 8 — ITERATE
- `GET /api/submissions/{id}/state` — current state + history
- `POST /api/submissions/{id}/iterate` — evaluate and propose next action
- `POST /api/approval-gates/{id}/respond` — respond to gate
- `GET /api/approval-gates/pending` — list pending gates

### Cross-cutting
- `GET /api/submissions/{id}/timeline` — unified timeline
- `GET /api/submissions/{id}/budget` — budget summary

---

## 3. n8n Workflows

| Workflow | Webhook | Claude Task | Callback |
|----------|---------|-------------|----------|
| RESEARCH | `/webhook/research` | Credibility scoring, gap coverage assessment | `/api/submissions/{id}/research/callback` |
| SYNTHESIZE | `/webhook/synthesize` | Playbook generation, MVT design | `/api/submissions/{id}/synthesize/callback` |
| EXECUTE | `/webhook/execute` | None (deterministic) | `/api/executions/{id}/callback` |
| MONITOR | `/webhook/monitor` | Data sufficiency assessment | `/api/executions/{id}/monitor/callback` |
| DIAGNOSE | `/webhook/diagnose` | Hypothesis generation, change requests | `/api/executions/{id}/diagnose/callback` |

Host scripts: `claude-research.sh`, `claude-synthesize.sh`, `claude-diagnose.sh`

---

## 4. UI

### Dashboard Enhancements
- New status tabs for all pipeline states
- Pipeline progress stepper per submission
- Iteration badge ("Iteration 2/5")
- Pending approvals banner

### Submission Detail — New Sections
- Research dossiers (per-gap accordion)
- Execution playbook (steps, MVT, approve/reject, version selector with diff)
- Execution progress (step tracker, budget burn, artifacts)
- Performance report (metrics, signals, trends)
- Diagnosis (classification, hypotheses, recommendation)
- Iteration timeline (sidebar)

### New Pages
- `/approvals` — all pending approval gates with 72h countdown
- `/budget` — per-submission and global spend overview

---

## 5. State Machine

Pure TypeScript `evaluateTransition()` function. State stored in `idea_iterations`. Called by every callback handler after persisting results.

### Safety Constraints
- Iteration cap (default 5)
- Budget cap (per-idea + global)
- Time budget (wall-clock deadline)
- Single-variable discipline
- Observation minimums
- Circuit breaker (declining 3+ iterations)

### Approval Gates
- Playbook approval (before execution)
- Budget authorization (before paid steps)
- Iteration continuation (after diagnosis)
- Abandon confirmation
- Threshold extension

Auto-pause at 72 hours, never auto-approve.

---

## 6. External Service Adapters

All gated by env vars with `isConfigured()` / `healthCheck()` pattern.

| Service | Env Vars | Phases |
|---------|----------|--------|
| YouTube Data API v3 | `YOUTUBE_API_KEY` | 3 |
| Brave Search | `BRAVE_API_KEY` | 3 |
| Webflow | `WEBFLOW_API_TOKEN`, `WEBFLOW_SITE_ID` | 5 |
| Instantly | `INSTANTLY_API_KEY` | 5 |
| Stripe | `STRIPE_SECRET_KEY` | 5, 6 |
| Meta Ads | `META_ACCESS_TOKEN`, `META_AD_ACCOUNT_ID` | 5, 6 |
| Google Ads | `GOOGLE_ADS_*` | 5, 6 |
| PostHog | `POSTHOG_API_KEY`, `POSTHOG_HOST` | 6 |

---

## 7. A/B Testing

`playbook_experiments` groups parallel playbook variants. Each variant:
- Gets its own `execution_log` and `performance_report`
- Diagnosis compares variant performance
- Winner becomes base for next iteration
- `test_variable` field ensures single-variable discipline is auditable
