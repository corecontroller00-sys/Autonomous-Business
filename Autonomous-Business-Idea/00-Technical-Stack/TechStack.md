# Technical Stack — Autonomous Business Idea Testing Agent

## Confirmed Decisions

### Database — Supabase (Local Docker Instance)

- **Instance:** Locally hosted Supabase (existing Docker deployment on `supabase-db`)
- **Database name:** `AutonomousBusiness` (new database on the existing Supabase container)
- **Access:** `docker exec supabase-db psql -U postgres -d AutonomousBusiness -c "<SQL>"`
- **API:** Supabase REST API on port `8000`, Pooler on ports `5432`/`6543`
- **Source material storage:** Raw transcripts and source content stored locally in `source_documents` table — no cross-database dependency on ProcessVault
- **Responsibilities:** All core tables across all 8 stages (submissions, idea_models, gap_reports, research_dossiers, execution_playbooks, execution_logs, performance_reports, diagnosis_reports, audit_log, etc.)

### Workflow Orchestration — n8n (Local Instance)

- **Instance:** Locally hosted n8n (existing Docker deployment)
- **Role:** Reusable workflows called to process phases where possible
- **Phase mapping:** Each stage (INGEST → ANALYZE → RESEARCH → SYNTHESIZE → EXECUTE → MONITOR → DIAGNOSE → ITERATE) maps to one or more n8n workflows
- **Trigger patterns:**
  - Webhook triggers for API-initiated phase transitions
  - Cron triggers for monitoring/observation window checks
  - Manual triggers for human-initiated operations
- **Integration:** `n8n_workflow_runs` table in AutonomousBusiness links business steps to n8n execution IDs for full auditability
- **Reusability:** Common sub-workflows for LLM calls, credential retrieval, budget checks, approval gates, and error handling

#### n8n Quick Reference

| Item | Value |
|------|-------|
| **Web UI** | http://localhost:5678 |
| **Container name** | `n8n` |
| **Image** | `n8nio/n8n:latest` |
| **Docker Compose** | `C:\host-n8n-supabase\docker-compose.yml` |
| **Compose project** | `n8n_supabase_4e5f11ea_n8n` |
| **n8n internal storage** | Docker volume `n8n_supabase_4e5f11ea_n8n_n8n_storage` → `/home/node/.n8n` |
| **Shared data mount** | `C:\host-n8n-supabase\shared` → `/data/shared` |
| **Backup mount** | `C:\host-n8n-supabase\n8n\backup` → `/backup` |
| **n8n Postgres container** | `n8n_supabase_4e5f11ea_n8n-postgres-1` |
| **n8n Postgres port** | `5439` (host) → `5432` (container) |
| **n8n Postgres DB** | `postgres` (user: `postgres`) |
| **Docker networks** | `n8n_supabase_4e5f11ea_n8n_n8n-network`, `n8n_supabase_4e5f11ea_n8n_supabase-network` |
| **Node.js version** | 22.22.0 |
| **API auth** | Required (web UI uses session auth; API calls need an API key configured in n8n settings) |

#### n8n Current State (as of 2026-03-01)

- **92 total workflows** (2 active, 90 inactive)
- **7 stored credentials** (Postgres ×2, Google Docs OAuth, HTTP Header Auth, HTTP Basic Auth, SSH ×2)
- **Active workflows:** `YouTube Transcript to Supabase`, `OpenClaw Gateway Watchdog`
- **Existing phase workflows (inactive):** Phase 1–7 + Scheduled Social Posting, Uptime Monitor, TMP DB Transcript Query

#### n8n Common Commands

```bash
# Query n8n's own Postgres database
docker exec n8n_supabase_4e5f11ea_n8n-postgres-1 psql -U postgres -c "<SQL>"

# List all workflows
docker exec n8n_supabase_4e5f11ea_n8n-postgres-1 psql -U postgres -c "SELECT id, name, active FROM workflow_entity ORDER BY name;"

# List credentials (names only, not secrets)
docker exec n8n_supabase_4e5f11ea_n8n-postgres-1 psql -U postgres -c "SELECT name, type FROM credentials_entity;"

# Check recent executions
docker exec n8n_supabase_4e5f11ea_n8n-postgres-1 psql -U postgres -c "SELECT id, \"workflowId\", finished, \"startedAt\" FROM execution_entity ORDER BY \"startedAt\" DESC LIMIT 10;"

# Restart n8n
docker restart n8n

# View n8n logs
docker logs n8n --tail 50

# Start/stop the full stack (n8n + its Postgres)
cd C:\host-n8n-supabase && docker compose up -d
cd C:\host-n8n-supabase && docker compose down
```

### Web Interface — Next.js

- **Framework:** Next.js (App Router)
- **Role:** User-facing dashboard for interacting with the entire workflow
- **Key views:**
  - Idea submission form (URL + annotations)
  - Pipeline dashboard (all ideas with current state)
  - Idea detail view (full lifecycle: model → gaps → research → playbook → execution → monitoring → diagnosis)
  - Approval queue (budget, outreach, publication, playbook approvals)
  - Execution monitor (real-time action log, artifact viewer)
  - Budget tracker (per-idea and global spend)
  - Iteration history (playbook versions, diffs, diagnosis reports)
- **Data layer:** Drizzle ORM (`drizzle-orm` + `postgres` driver) connecting directly to `supabase-db` via `DATABASE_URL`. The `@supabase/supabase-js` client is **not used** — PostgREST is not configured for the `AutonomousBusiness` database, and Drizzle provides typed queries, native transaction support (required for `FOR UPDATE SKIP LOCKED`), and migration tooling via `drizzle-kit`.
- **Migrations:** Drizzle Kit (`drizzle-kit`) — schema defined in `lib/db/schema.ts`, migrations generated to `drizzle/migrations/`, applied via `npx drizzle-kit migrate`
- **Real-time (post-MVP):** Supabase Realtime subscriptions for live status updates and approval notifications — deferred until PostgREST/Realtime is configured for `AutonomousBusiness`. MVP uses polling.

---

## Suggested Technology Choices

### AI / LLM Layer

| Tool | Purpose | Stages |
|------|---------|--------|
| **Claude API** (Anthropic) | Business model classification, gap analysis, credibility assessment, synthesis, diagnosis | 1, 2, 3, 4, 7 |
| **Zod** | Schema validation for all LLM-extracted structured data (idea models, gap reports, playbooks) | All |

> Claude is used for all reasoning-intensive tasks. Every LLM call is logged in `api_calls_log` with token counts and cost for full auditability.

### Transcript & Content Extraction

| Tool | Purpose | Cost | Stages |
|------|---------|------|--------|
| **yt-dlp** | Primary YouTube transcript extraction | Free | 1, 3 |
| **Supadata API** | Transcript fallback when yt-dlp fails | Paid (per-call) | 1, 3 |
| **Whisper** (local or API) | Audio transcription fallback for videos without captions | Free (local) / Paid (API) | 1 |
| **Firecrawl** | Web page content extraction for blog posts, articles, documentation | Paid | 1 (future), 3 |

### Research & Search

| Tool | Purpose | Stages |
|------|---------|--------|
| **YouTube Data API v3** | Video search, metadata retrieval, channel info | 3 |
| **Brave Search API** | Web search for non-YouTube research sources | 3 |
| **Reddit API** | Community sentiment, practitioner discussions | 3 |

### Execution Layer — External Services

| Tool | Purpose | Stages |
|------|---------|--------|
| **Webflow API** | Landing page creation and deployment | 5 |
| **Instantly** | Cold email campaigns with deliverability and metrics | 5, 6 |
| **Stripe API** | Payment collection, checkout pages, revenue tracking | 5, 6 |
| **Meta Ads API** | Facebook/Instagram ad campaign management | 5, 6 |
| **Google Ads API** | Google Ads campaign management | 5, 6 |

### Monitoring & Analytics

| Tool | Purpose | Stages |
|------|---------|--------|
| **PostHog** (self-hosted or cloud) | Web analytics, event tracking, funnel analysis for landing pages | 6 |
| **Instantly dashboard** | Email open/click/reply rate tracking | 6 |
| **Stripe Dashboard API** | Revenue and payment metrics | 6 |

### Security & Credentials

| Tool | Purpose |
|------|---------|
| **Supabase Vault** | Encrypted credential storage (API keys, tokens) — uses the existing `credential_vault` table pattern |
| **Supabase RLS** | Row-level security for multi-idea data isolation |

> Supabase Vault is preferred over HashiCorp Vault to keep the stack consolidated on the existing Supabase instance. Credentials are scoped per-idea and per-service.

### State Machine & Orchestration Logic

| Tool | Purpose |
|------|---------|
| **n8n workflow logic** | Deterministic state machine for the 8-stage loop — implemented as n8n workflows with conditional routing, not LLM-driven |
| **Drizzle ORM** | Typed database access with native transaction support — used by Next.js for all reads/writes to `AutonomousBusiness` |
| **Drizzle Kit** | Schema migrations — `lib/db/schema.ts` is the source of truth, generates versioned SQL migration files |
| **Supabase Postgres** | State persistence, transition logging, checkpoint storage |
| **Supabase Realtime** | Event-driven triggers for state transitions and approval notifications to the Next.js UI (post-MVP) |

> The Requirements Scaffold specifies a "deterministic state machine, not LLM." n8n's conditional workflow nodes serve this role — each state transition is a defined path with guard conditions checked via database queries.

### Human-in-the-Loop

| Tool | Purpose |
|------|---------|
| **Next.js approval UI** | Primary approval interface for budget, outreach, publication, and playbook gates |
| **Telegram Bot** (planned) | Mobile-friendly approval notifications and quick approve/deny |
| **Supabase Realtime** | Push notifications to UI when approval is needed |

> All approval gates timeout after 72 hours → auto-pause (never auto-approve). Every decision is logged in `audit_log`.

### Next.js UI Libraries (Suggested)

| Library | Purpose |
|---------|---------|
| **shadcn/ui** | Component library (consistent, accessible, customizable) |
| **Tailwind CSS** | Utility-first styling |
| **TanStack Table** | Data tables for pipeline views, execution logs, metrics |
| **Recharts** or **Tremor** | Charts for performance reports, budget tracking, trend visualization |
| **React Hook Form + Zod** | Form handling with the same validation schemas used server-side |

---

## Architecture Overview

```
┌─────────────────────────────────────────────────────────────┐
│                     Next.js Frontend                         │
│  (Dashboard, Approval Queue, Execution Monitor, Submission) │
└──────────────────────────┬──────────────────────────────────┘
                           │ Drizzle ORM (direct Postgres)
                           ▼
┌─────────────────────────────────────────────────────────────┐
│              Supabase (Local Docker)                         │
│  ┌──────────────────┐  ┌──────────┐  ┌──────────────────┐  │
│  │ AutonomousBusiness│  │ Realtime │  │   Vault          │  │
│  │ (all core tables) │  │ (events) │  │ (credentials)    │  │
│  └──────────────────┘  └──────────┘  └──────────────────┘  │
│  ┌──────────────────┐                                      │
│  │      Auth        │                                      │
│  │    (users)       │                                      │
│  └──────────────────┘                                      │
└──────────────────────────┬──────────────────────────────────┘
                           │ Webhook triggers / DB polling
                           ▼
┌─────────────────────────────────────────────────────────────┐
│                    n8n (Local Docker)                        │
│                                                             │
│  ┌───────┐ ┌───────┐ ┌────────┐ ┌──────────┐ ┌─────────┐  │
│  │INGEST │→│ANALYZE│→│RESEARCH│→│SYNTHESIZE│→│ EXECUTE │  │
│  └───────┘ └───────┘ └────────┘ └──────────┘ └────┬────┘  │
│                                                    ▼        │
│  ┌─────────┐ ┌─────────┐ ┌─────────┐                      │
│  │ ITERATE │←│DIAGNOSE │←│ MONITOR │                       │
│  └────┬────┘ └─────────┘ └─────────┘                       │
│       │ (loops back to ANALYZE/RESEARCH/SYNTHESIZE)         │
│                                                             │
│  Shared sub-workflows:                                      │
│  • LLM Call (Claude API + logging)                          │
│  • Budget Check & Authorization                             │
│  • Human Approval Gate                                      │
│  • Error Handler (retry + escalation)                       │
│  • Credential Fetch (Supabase Vault)                        │
└─────────────────────────────────────────────────────────────┘
         │                    │                    │
         ▼                    ▼                    ▼
   ┌──────────┐     ┌──────────────┐     ┌──────────────┐
   │Claude API│     │External APIs │     │Execution APIs│
   │(Anthropic)│    │(YouTube,Brave│     │(Webflow,     │
   │          │     │ Reddit)      │     │ Instantly,   │
   └──────────┘     └──────────────┘     │ Stripe, Ads) │
                                         └──────────────┘
```

---

## Key Design Principles

1. **n8n as the backbone** — Phase processing, state transitions, and integrations flow through reusable n8n workflows. This keeps orchestration visual, auditable, and modifiable without code deploys.
2. **Supabase as single source of truth** — All data lives in the local Supabase instance. Raw source material is stored in `source_documents` within `AutonomousBusiness` — no cross-database dependencies.
3. **Next.js for human interaction** — All human touchpoints (submission, monitoring, approvals, diagnostics) go through the Next.js UI.
4. **Claude for reasoning, n8n for routing** — LLM handles analysis and synthesis; n8n handles deterministic state management and orchestration logic.
5. **Auditability everywhere** — Every API call, state transition, human decision, and dollar spent is logged with full lineage back to the originating idea.
