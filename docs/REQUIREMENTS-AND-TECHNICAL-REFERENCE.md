# Autonomous Business Idea Testing Agent — Requirements & Technical Reference

> **Purpose of this document:** ground-truth reference for AI-assisted development (Claude Code) and human contributors. It describes what the web application is required to do, the tech stack, how the system works end-to-end, what data is tracked, and the shape of the database schema. When code and this document disagree, the code wins — update this document.
>
> **Last reviewed:** 2026-07-12 · **Companion docs:** `CLAUDE.md` (repo root, working conventions), `docs/COMPREHENSIVE-USER-GUIDE.md` (user-facing guide), `docs/plans/` (design plans).

---

## 1. What the System Is

The system takes a YouTube URL containing a business idea and autonomously tests that idea through an 8-phase pipeline:

```
INGEST → ANALYZE → RESEARCH → SYNTHESIZE → PLAN → EXECUTE → MONITOR → DIAGNOSE → ITERATE
                                  |          |                            |
                             [Approval]  [Approval]                 [Approval]
                              playbook    revision               continue/abandon
```

The **Next.js app in `web/` is the control plane**: it owns the database, builds prompts, orchestrates state, enforces budgets and approval gates, and renders the UI. The **heavy AI/automation work is delegated to n8n**, which runs yt-dlp and the Claude CLI (via SSH to the host) and POSTs results back to callback API routes. n8n is a required component, not optional.

### Functional requirements (per phase)

| Phase | Requirement | Human action |
|-------|-------------|--------------|
| **1. INGEST** | Download transcript (yt-dlp), extract **processes** with cited steps, techniques, decision frameworks, common mistakes, tools, metrics, assumptions. Source-level classification (business model type, time sensitivity, summary, tags) goes on the source document. | None (auto) |
| **1.5 CITATION VERIFY** | Deterministic (no-LLM) fuzzy match of each step's citation quote against the transcript near its claimed timestamp. Threshold 0.8 within a 90s window; failure caps step confidence at 0.4. | None (auto) |
| **2. ANALYZE** | Score each process for completeness against a business-model-specific framework variant; produce gaps with severity 1–5, researchability, and a 3-bucket taxonomy (`assumption` / `open_question` / `withheld`). Auto-triggered after INGEST. | None (auto) |
| **3. RESEARCH** | For researchable gaps, find sources (Brave Search, YouTube Data API), score credibility (5-signal model), record coverage and source conflicts. Gaps may also be resolved by semantic match against the process library. | None (auto) |
| **4. SYNTHESIZE** | Merge extraction + gaps + research into an **execution playbook**: ordered steps with automation tier, cost estimates, MVT definition, budget cap, time budget, abandon criteria. Optional A/B experiment variants. | **Approve playbook** |
| **5. PLAN (revision)** | On playbook approval, create a **project** + **revision**; generate an n8n workflow JSON automating the playbook, with a per-step automation assessment against the tool registry. | **Approve revision** |
| **6. EXECUTE** | Deploy/activate the workflow, run steps, record actions, artifacts, and spend against budget. High-cost steps raise budget authorization gates. | Budget auth (sometimes) |
| **7. MONITOR** | Collect performance metrics, qualitative signals, and slow-burn indicators over per-channel minimum observation windows (e.g. cold email 72h, paid landing page 7d). Re-monitoring runs on a schedule. | None (waits) |
| **8. DIAGNOSE** | Classify results (working / partial / not_working / insufficient_data), detect regression vs prior iterations and oscillation, generate ranked hypotheses and change requests, recommend tweak / pivot / research / abandon. | **Continue / abandon / confirm success** |
| **ITERATE** | Tweak/pivot loops back to SYNTHESIZE with a new revision; research recommendation loops to ANALYZE. Circuit breakers can force abandonment. | Via gates |

### Safety requirements (non-negotiable invariants)

- **Approval gates** pause the pipeline at playbook approval, revision approval, budget authorization, iteration continuation, abandon confirmation, and threshold extension. Gates expire after **72 hours**.
- **Circuit breakers** in the state machine force `ABANDONED`: budget cap exceeded, iteration cap reached (default 10), time budget deadline passed.
- **Autopilot never auto-approves**: abandon/success confirmations, budget authorizations, threshold extensions, budget-cap increases, or a first-cycle playbook. See §6.
- All external spend is recorded (`api_calls_log`) and all state-changing events audited (`audit_log`).
- Generated n8n workflows are always imported **inactive**.
- The weekly LLM retrospective is **advisory only** — suggestions are surfaced on `/health`, never auto-applied.

---

## 2. Tech Stack

| Layer | Technology |
|-------|-----------|
| Framework | Next.js 16 (App Router, `src/` dir), React 19, TypeScript 5 |
| Styling / UI | Tailwind CSS 4, shadcn/ui (radix-ui), lucide-react |
| Database | PostgreSQL (Supabase Docker container) + **pgvector** (1024-dim embeddings, HNSW index on library) |
| ORM / migrations | Drizzle ORM + drizzle-kit (`web/drizzle/migrations/`), drizzle-zod |
| Validation | Zod 4 — one schema file per phase in `src/lib/schemas/` |
| Testing | Vitest 4 (`npm test` watch, `npm run test:run` once); integration tests hit the real database |
| Processing engine | n8n (Docker) — yt-dlp + Claude CLI over SSH; webhook/callback integration |
| LLM | Claude CLI via n8n (extraction: `claude-sonnet-4-6`); Anthropic API directly for library fit assessment |
| Embeddings | Voyage or OpenAI (configurable provider, 1024 dimensions) |
| External services | Brave Search, YouTube Data API, Webflow, Instantly, Stripe, Meta Ads, Google Ads, PostHog — all behind a `ServiceAdapter` interface |
| Package manager | npm · Dev server: `npm run dev` (port **3001**) · Import alias `@/*` → `web/src/*` |

**Database connection rule:** `DATABASE_URL` must point at the Supavisor **session-mode pooler (port 5432)** — never transaction mode (6543), which corrupted multi-statement transactions and stranded zombie backends. `prepare: false` in `connection.ts` is intentional.

---

## 3. How It Works — Architecture

### 3.1 Trigger → n8n → callback loop

Every async phase follows the same shape:

1. An API route (or the scheduler) calls a **trigger** in `src/lib/n8n/` (`trigger-analyze.ts`, `trigger-research.ts`, …). The generic dispatcher is `webhook-client.ts` → `triggerClaudePhase`; per-phase webhook/callback wiring lives in `phase-config.ts` / `phase-config.json`.
2. Prompts are built **app-side** in `src/lib/prompts/build/*` (they replaced n8n Code nodes) and shipped base64-encoded to n8n.
3. n8n runs the work and POSTs results to the matching **callback route** (e.g. `/api/submissions/[id]/callback`, `/api/executions/[id]/monitor/callback`). Payloads are validated with the Zod schemas in `src/lib/schemas/`.
4. The callback persists results, logs audit/cost rows, and advances the orchestrator.

Trigger failures are non-fatal — the submission stays queued and stuck-job recovery (n8n) or manual reprocess (`POST /api/submissions/[id]/reprocess`) picks it up. Callbacks are idempotent where re-delivery is possible (unique `run_id` on performance reports; one diagnosis per performance report).

### 3.2 Orchestrator (`src/lib/orchestrator/`)

- `state-machine.ts` — **pure function, no DB access**. `evaluateTransition(state, trigger, context)` → next state, action, approval requirement. States: `INGESTED → ANALYZED → RESEARCHED → SYNTHESIZED → PLANNING → EXECUTING → MONITORING → DIAGNOSED`, terminal `SUCCEEDED / ABANDONED / ERRORED`. Keep it pure; side effects belong elsewhere.
- `transitions.ts` — DB-backed application of transitions (`recordTransition`, `getIdeaContext`, `createApprovalGate`).
- `gate-response.ts` — `respondToGate` applies approve/reject side effects. **Approving a playbook must create the execution log, update playbook status, AND trigger the next phase**; approving after EXECUTE creates monitoring schedules.
- `gate-expiration.ts` — expires gates at 72h.
- `autonomy.ts` — pure `evaluateAutoApproval` + `getEffectivePolicy` (global policy row + per-submission override).
- `iterate.ts` — post-diagnosis iteration decision.

### 3.3 Projects, revisions, iterations

Playbook approval creates a **project** (budget cap, time budget, max iterations, cumulative spend, current revision). Each attempt is a **revision** (versioned, parent-linked, holds the generated n8n `workflow_json`, automation assessment, and deployment state: `draft → planned → pending_approval → approved → deployed → active → completed | superseded | failed`). Iterations (tweak/pivot) create new revisions; every state entry/exit is recorded in `idea_iterations`.

### 3.4 Scheduler / autopilot (`src/lib/scheduler/`)

A single heartbeat — `POST /api/scheduler/tick` (called by an n8n schedule ~every 5 min; authenticated with `X-Scheduler-Secret`) — runs `runTick`, which executes in order:

1. **housekeeping** — expire stale gates, drain the ingest queue
2. **monitoring cadence** — re-trigger MONITOR for due `monitoring_schedules`
3. **autopilot** — auto-approve eligible gates per the autonomy policy
4. **experiments** — conclude A/B playbook experiments, route the winner through an iteration gate
5. **health snapshot** (daily) — aggregate pipeline metrics into `pipeline_health_snapshots`
6. **retrospective** (weekly) — LLM review via the Claude Phase Runner, advisory only

Daily/weekly runners are gated by `last_*_at` markers in `system_settings`. A **kill switch** (`/api/scheduler/pause|resume`) skips autopilot and monitoring but *not* health snapshots. Every tick is recorded in `scheduler_runs`.

### 3.5 Process library & knowledge layer (M4)

High-depth processes can be **promoted** to `library_processes` — a frozen `content_snapshot` plus quality signals (depth score, citation verification rate, execution evidence) and lifecycle status `candidate → validated → proven` (upgrades happen automatically when diagnoses report success) or `archived`. Gaps are semantically matched against the library (pgvector cosine, optional LLM fit-assessment pass); accepted matches feed playbook steps with provenance (`playbook_steps.source_type` + `library_process_id`). The **Workflow Designer** turns a library process into an editable `WorkflowSpec` that compiles to a generation prompt; Claude returns n8n workflow JSON stored as versioned `workflow_artifacts` (locally validated, imported to n8n inactive). `/knowledge` organizes library processes into user collections.

### 3.6 Authentication of machine endpoints

- **n8n → app callbacks** (~16 routes: all `*/callback`, `internal/n8n-runs`, `source-document`, budget authorizations): `requireCallbackSecret` checks the `N8N_CALLBACK_SECRET` header. If the env var is **unset, verification is skipped with a console warning** (deploy-rollout affordance) — don't rely on that in production.
- **Scheduler tick**: separate `SCHEDULER_SECRET` via `X-Scheduler-Secret`; strict 401 on mismatch, no skip fallback.
- The UI/API has no user auth layer (single-operator local tool).

---

## 4. What Is Tracked

| Concern | Where | Notes |
|---------|-------|-------|
| **API spend** | `api_calls_log` via `logApiCall` (`src/lib/audit/api-cost.ts`) | Per call: stage, service, model, tokens/units, estimated USD (6 dp), duration, success. Feeds `/budget` and health snapshots. |
| **Audit trail** | `audit_log` via `logAudit` (`src/lib/audit/log.ts`) | Every gate response, autopilot approval, transition, housekeeping action. `metadata.submissionId` is read back by `/api/autopilot/activity` and the digest. |
| **Budgets** | `projects.cumulative_spend_usd`, `execution_logs.total/cumulative_spend_usd`, `budget_authorizations` | Enforced by `src/lib/budget/controller.ts` and state-machine circuit breakers. |
| **n8n runs** | `n8n_workflow_runs` (via `POST /api/internal/n8n-runs`) | Links submissions/processes to n8n execution IDs; powers `/api/submissions/[id]/logs`. |
| **Pipeline state history** | `idea_iterations` | Every state entered/exited, with trigger and metadata. |
| **Scheduler health** | `scheduler_runs`, `system_settings` (last-run markers, kill switch) | `/api/scheduler/status` reports stale heartbeat. |
| **Pipeline health** | `pipeline_health_snapshots` (daily), `pipeline_retrospectives` (weekly, advisory) | Rendered on `/health`: error rate, cost/day, gate latency, autopilot share, research coverage, citation verification rate. |
| **Library usage** | `library_processes.times_suggested/applied/succeeded`, `execution_evidence` | Drives candidate → validated → proven promotion. |
| **Citation quality** | `process_steps.citation_verified/_match_score/_matched_line` | Deterministic verification, re-runnable and idempotent. |

---

## 5. Database Schema (Drizzle — `web/src/lib/db/schema.ts`, single file, ~60 tables)

All tables use `uuid` PKs (`defaultRandom()`), `timestamptz` timestamps, extensive CHECK constraints (score ranges 0.0–1.0, text length caps), and cascade deletes from parent entities. Child tables of a phase cascade from that phase's report/parent row.

### Table groups

**Lookups (seeded):** `business_model_types`, `submission_sources`, `step_categories`, `business_functions`.

**Core intake:** `submissions` (status enum spans the whole pipeline: `pending_validation → queued → processing → ingested → analyzed → … → succeeded | abandoned`; partial unique index on URL allows re-submitting rejected/failed URLs), `source_documents` (transcript + source-level classification), `rate_limits`, `processing_limits` (per-stage concurrency).

**INGEST v2 (process-centric):** `processes` (depth score, citations, per-process pipeline/analyze tracking) with children `process_steps` (tips, gotchas, citation + verification columns), `techniques`, `decision_frameworks`, `common_mistakes`, `process_tools`, `process_metrics`, `process_assumptions`.

**Deprecated v1 (readable, never written):** `idea_models`, `claimed_process_steps`, `claimed_metrics`, `tools_mentioned`, `assumptions`, `category_tags` — retained for historical rows until the drop migration; do not write to these.

**ANALYZE:** `gap_reports` (completeness score, framework variant; FK to process — the `idea_model_id` FK is legacy), `gaps` (severity 1–5, researchability, status, 3-bucket `gap_type`, `withheld_types[]` only when withheld, impact, recommendation, evidence quote, nullable 1024-dim `embedding`), `gap_dependencies`.

**RESEARCH:** `research_dossiers` (per gap: coverage, synthesis notes), `research_sources` (credibility score + breakdown, coverage), `source_conflicts` (A/B source pairs, resolution).

**SYNTHESIZE:** `playbook_experiments` (A/B: test variable, hypothesis, winner), `execution_playbooks` (versioned, MVT jsonb, budget cap, time budget, abandon criteria, status), `playbook_steps` (automation tier, cost/hours estimates, data handling, provenance: `source_type` + `library_process_id`).

**EXECUTE:** `budget_authorizations`, `execution_logs` (per-run spend, cumulative spend, links playbook + revision), `execution_actions` (action, parameters, artifacts jsonb, result, cost, PII flag).

**MONITOR:** `performance_reports` (observation window, data completeness, unique `run_id` for idempotency — many reports per execution log are legitimate), `performance_metrics`, `qualitative_signals`, `slow_burn_indicators`.

**DIAGNOSE:** `diagnosis_reports` (classification, recommendation, regression flags, unique per performance report), `hypotheses` (confidence, test cost/time, evidence for/against), `change_requests`, `gap_addendums`.

**ITERATE / gates:** `idea_iterations`, `approval_gates` (gate type, jsonb payload/response, status, `expires_at`).

**Projects & revisions:** `projects`, `revisions` (unique per project+version, `workflow_json`, `n8n_workflow_id`, automation assessment), `tool_registry` (tool → n8n node type, capabilities, credential key).

**Library / knowledge:** `library_processes` (frozen `content_snapshot`, status lifecycle, usage counters, `embedding` with HNSW index, promoted by human/auto/importer), `gap_library_matches` (similarity, rank, fit score/verdict, status), `workflow_specs` (one per library process), `workflow_artifacts` (versioned generated n8n JSON + validation + exact prompt used), `knowledge_collections`, `knowledge_collection_items`.

**System-wide:** `api_calls_log`, `audit_log`, `n8n_workflow_runs`, `system_settings` (key/jsonb value), `scheduler_runs`, `autonomy_policies` (one global row with NULL submission + per-submission overrides), `monitoring_schedules` (interval, next run, max observations, diagnose policy), `pipeline_health_snapshots`, `pipeline_retrospectives`.

### Key enums (must stay aligned with prompts and Zod schemas)

- `submission_status` — 18 values covering the whole pipeline.
- `gate_type` — `playbook_approval, budget_authorization, iteration_continuation, abandon_confirmation, threshold_extension, revision_approval`.
- `gap_type` — `assumption, open_question, withheld`; `withheld_type` — `verbal_withhold, visual_redaction, undemonstrated_claim, pointer_to_paid`.
- `diagnosis_classification` — `working, partial, not_working, insufficient_data`; `diagnosis_recommendation` — `tweak, pivot, research, abandon`.
- `automation_tier` — `full, semi, manual`; `data_handling` — `none, public_only, pii_involved`.
- `library_process_status` — `candidate, validated, proven, archived`; `revision_status` — 9 values (see §3.3); `autonomy_level` — `manual, semi, full`.

**Rule:** Zod enum values in callback schemas MUST exactly match the wording in the prompt builders — mismatches have caused real pipeline failures.

---

## 6. Autonomy Policy (what autopilot may and may not do)

| Level | Auto-approves | Never |
|-------|---------------|-------|
| `manual` | Nothing | — |
| `semi` | "tweak" iteration continuations within cost caps; playbook/revision **re**-approvals from iteration 2 onward | Pivots, budget authorizations, abandon/success, threshold extensions |
| `full` | Semi + "pivot" continuations | Abandon/success confirmations, budget authorizations, threshold extensions, cap increases, first-cycle playbooks |

Cost guards on every auto-approval: `max_auto_iteration_cost_usd` (default $50), `min_budget_remaining_usd` (default $25), `max_auto_approvals_per_day` (default 10). The decision function `evaluateAutoApproval` is pure and unit-tested — extend it there, not in the scheduler.

---

## 7. UI Surface (pages)

| Route | Purpose |
|-------|---------|
| `/` | Redirects to `/dashboard` |
| `/dashboard` | Submissions table (polls 5s) with 8-phase pipeline stepper, pending-approvals banner, autopilot status card |
| `/submit` | Submit a YouTube URL (source, annotations); surfaces typed errors (INVALID_URL, DUPLICATE_URL, RATE_LIMITED, …) |
| `/submissions/[id]` | Full pipeline detail: processes/citations, gaps, research, playbooks, execution, monitoring, diagnosis, iteration actions |
| `/submissions/[id]/package` | Rendered Cowork-style Markdown package (SOPs, gap register) with zip download |
| `/approvals` | Pending gates (polls 10s) with countdowns and approve/reject |
| `/budget` | Global + per-submission spend vs caps |
| `/health` | Daily health trend tiles + weekly retrospective (acknowledge/dismiss) |
| `/library`, `/library/[id]`, `/library/[id]/workflow` | Process library browser, detail, and Workflow Designer |
| `/knowledge` | Collections/filters over the library (processes, workflows, sources) |
| `/settings/automation` | Autonomy policy editor + scheduler status |
| `/help` | Static phase-by-phase explainer |

## 8. API Surface (summary — see route files for details)

- **`/api/submissions`** — create/list; per-id: detail, `callback`, `source-document`, `reprocess`, `review`, `verify-citations`, `state`, `timeline`, `logs`, `budget`, `research(+callback)`, `synthesize(+callback)`, `iterate`, `diagnosis`, `package`, `autonomy`.
- **`/api/executions/[id]`** — detail, `callback`, `monitor(+callback)`, `performance`, `diagnose(+callback)`.
- **`/api/playbooks/[id]`** — detail, `approve`, `reject`, `execute`.
- **`/api/approval-gates`** — list; `[id]/respond`.
- **`/api/budget-authorizations/[id]`** — `approve`, `deny`.
- **`/api/revisions/[id]/plan/callback`** — plan-revision result.
- **`/api/processes/[id]`** — `analyze(+callback)`, `promote`.
- **`/api/gaps/[id]/matches`** — list; `[matchId]` accept/reject.
- **`/api/library`** — list/create; `[id]` detail/update, `workflow-spec` (+`prompt`, `generate`), `backfill-embeddings`.
- **`/api/workflow-specs/[id]`** — `callback`, `artifacts`; **`/api/workflow-artifacts/[id]`** — `json`, `import`.
- **`/api/knowledge`** — `sidebar`, `items`, `collections` CRUD (+items).
- **`/api/autonomy`**, **`/api/autopilot/activity`**, **`/api/scheduler`** (`tick`, `status`, `pause`, `resume`, `retrospective/callback`), **`/api/retrospectives`**, **`/api/health-snapshots`**, **`/api/internal/n8n-runs`**.

Convention: every async phase has a paired **trigger route** and **callback route**; callbacks are secret-authenticated and idempotent.

## 9. Lib Module Map (`web/src/lib/`)

| Module | Responsibility |
|--------|----------------|
| `orchestrator/` | State machine (pure), transitions (DB), gates, autonomy, iteration |
| `n8n/` | Webhook triggers, Claude Phase Runner dispatcher, phase config, n8n REST client (deploys always inactive) |
| `prompts/build/` | App-side prompt builders per phase (replaced n8n Code nodes) |
| `schemas/` | Zod validation per phase (callbacks in, prompt data out) |
| `db/` | Connection (session pooler, `prepare:false`), schema, reset/seed |
| `audit/` | `logAudit`, `logApiCall` — the two cross-cutting logging primitives |
| `budget/` | Budget checks, authorizations, actual-spend recording |
| `scheduler/` | `runTick` + sub-runners (housekeeping, cadence, autopilot, experiments, snapshot, retrospective), `system_settings` accessors |
| `library/` | Promotion, content snapshots, quality signals, taxonomy, pgvector matching, LLM fit assessment |
| `embeddings/` | Provider-agnostic client (Voyage/OpenAI, 1024-dim), deterministic embed-text builders, vector SQL helpers |
| `verification/` | Deterministic citation verification (phase 1.5) |
| `analysis/` | Post-research effective completeness scoring |
| `diagnose/` | Regression/oscillation detection, monitor follow-up decisions |
| `monitor/` | Per-channel minimum observation windows |
| `frameworks/` | Business-model framework variants used by ANALYZE |
| `services/` | External tool adapters (`ServiceAdapter`), registry, playbook automation assessment, project/revision creation |
| `workflow-designer/` | WorkflowSpec types, default spec derivation, prompt compilation, callback parsing, local n8n JSON validation |
| `render/` | Pure Markdown package renderers (overview, 15-section SOP, playbook, gaps register) |
| `knowledge/` | Smart-filter SQL for the knowledge manager |
| `api/` | Route helpers: errors, rate limit, URL validation, ingest concurrency queue, callback auth |
| `notify/` | No-op DashboardNotifier + digest builder (the dashboard is the notification surface; never route operator notices through Instantly) |

## 10. Environment Configuration (`web/.env.local`)

| Variable | Purpose |
|----------|---------|
| `DATABASE_URL` | Postgres via session-mode pooler, port 5432 (required) |
| `N8N_WEBHOOK_BASE_URL`, `N8N_WEBHOOK_SECRET` | App → n8n webhook triggers |
| `N8N_CALLBACK_SECRET` | n8n → app callback auth (skipped with warning if unset) |
| `APP_CALLBACK_BASE_URL` | Base URL n8n uses to call back into the app |
| `N8N_API_URL`, `N8N_API_KEY` | n8n REST API (workflow deploy/import) |
| `SCHEDULER_SECRET` | Heartbeat tick auth (strict) |
| `ANTHROPIC_API_KEY` | Library match fit assessment |
| `EMBEDDING_PROVIDER`, `EMBEDDING_MODEL`, `VOYAGE_API_KEY` / `OPENAI_API_KEY` | Embeddings |
| `BRAVE_API_KEY`, `YOUTUBE_API_KEY` | Research |
| `WEBFLOW_*`, `INSTANTLY_API_KEY`, `STRIPE_SECRET_KEY`, `META_*`, `GOOGLE_ADS_*`, `POSTHOG_*` | Execution service adapters (each optional; unconfigured services throw `ServiceNotConfiguredError` and mark steps manual) |
| `LIBRARY_MATCH_SUGGEST_THRESHOLD`, `LIBRARY_AUTOACCEPT_*` | Library matching thresholds |

## 11. Development Rules of Thumb

1. **Keep `state-machine.ts` and `autonomy.ts` pure** — they are the unit-tested decision cores; DB side effects live in `transitions.ts`, `gate-response.ts`, and the scheduler.
2. **Never write to the deprecated v1 tables** (`idea_models` cluster); the process-centric v2 tables are the write path.
3. **Schema/prompt/Zod alignment**: changing an enum or field means updating the Drizzle schema, the Zod callback schema, and the prompt builder together.
4. **Callbacks must be idempotent** — n8n can re-deliver. Use unique keys (`run_id`, one-diagnosis-per-report) rather than trusting delivery-once.
5. **Migrations**: edit `schema.ts` → `npm run db:generate` → `npm run db:migrate`. Never hand-edit applied migrations.
6. **n8n workflow edits** made via `web/scripts/*` must update BOTH `workflow_entity` AND `workflow_history` in n8n's Postgres.
7. **Money is `numeric`**, not float; scores are `numeric(3,2)` with 0.0–1.0 CHECK constraints — follow the pattern for new columns.
8. **Generated/deployed n8n workflows start inactive**; activation is an explicit, human-visible step.
9. Tests: `npm run test:run` from `web/`; integration tests require the database up. A schema test asserts enum counts — update it when adding enum values.
