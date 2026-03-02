# Phase 01: INGEST — Implementation Plan

> Step-by-step plan to get the Ingest stage fully operational.
> Each section builds on the previous. Check off items as they are completed.

---

## Prerequisites

- [x] Supabase Docker instance running (`supabase-db`)
- [x] n8n Docker instance running (`n8n`) with SSH credential to host machine
- [x] Node.js v24.13.0 installed on host
- [x] npm v11.6.2 installed on host
- [x] Claude Code CLI v2.1.63 installed on host (used by n8n via SSH)
- [x] yt-dlp v2026.02.21 installed on host (`python -m yt_dlp`; requires deno JS runtime)
- [x] Python 3.14 with pip installed on host
- [x] deno installed on host (required by yt-dlp for YouTube JS extraction)
- [x] Git repository initialized

### Verified Infrastructure

| Component | Connection | Notes |
|-----------|-----------|-------|
| **Postgres (pooler)** | `postgresql://postgres.local-pooler:<password>@localhost:6543/AutonomousBusiness` | Session mode. Extended query protocol + transactions confirmed working. |
| **Postgres (pooler)** | `postgresql://postgres.local-pooler:<password>@localhost:5432/AutonomousBusiness` | Transaction mode. Also works, but 6543 preferred for ORM. |
| **n8n → host** | SSH node with `sshPassword` credential (`id: 9mMCPfH4EiQ4Ky5l`) | Existing "Claude Code Call" workflow (`-ZS0uFv2ecs3SLxMHvHk0`) confirms pattern. |
| **yt-dlp** | `python -m yt_dlp` (not on PATH; binary not in `C:\Python314\Scripts\`) | Subtitle download confirmed working with deno runtime. |
| **Claude CLI** | `claude -p "..." --output-format json` | Installed at system level; n8n runs via SSH to host. |

> **Important:** The Supavisor pooler requires the tenant-prefixed username `postgres.local-pooler`. Plain `postgres` fails with "Tenant or user not found." The previous plan's connection string was wrong.

---

## 1. Database Setup — `AutonomousBusiness` on `supabase-db`

### 1.1 Create the database

- [ ] Create the `AutonomousBusiness` database on `supabase-db`
  ```bash
  docker exec supabase-db psql -U postgres -c "CREATE DATABASE \"AutonomousBusiness\";"
  ```

### 1.2 Schema definition — Drizzle as single source of truth

> **`postgres-design.sql` is a reference document, not an executable artifact.** All tables, enums, indexes, and seed data are defined in `src/lib/db/schema.ts` and created via Drizzle Kit migrations. Do NOT execute `postgres-design.sql` directly against the database — it exists to document the intended schema and concurrency patterns for human review.

The Drizzle schema (`src/lib/db/schema.ts`) must define the following. Use `postgres-design.sql` as the reference for column types, constraints, and indexes:

**Enums:**
- [ ] `submission_status` (`pending_validation`, `queued`, `processing`, `ingested`, `pending_review`, `approved`, `rejected`, `unprocessable`, `failed`)
- [ ] `time_sensitivity` (`evergreen`, `trending`, `time_boxed`, `unknown`)
- [ ] `risk_level` (`high`, `medium`, `low`)
- [ ] `source_type` (`youtube_video`, `blog_post`, `reddit_post`, `podcast`, `other`)
- [ ] `pipeline_stage` (`ingest`, `analyze`, `research`, `synthesize`, `execute`, `monitor`, `diagnose`, `iterate`)

**Lookup tables (with seed data embedded in the migration — see Section 1.3):**
- [ ] `business_model_types` — 8 types (`service`, `ecommerce`, `content_creator`, `marketplace`, `saas`, `community`, `devtool`, `other`)
- [ ] `submission_sources` — `human` (requires_review=false), `automation` (requires_review=true)
- [ ] `step_categories` — 15 categories (`infrastructure`, `tooling`, `market_research`, `audience_building`, `content_creation`, `lead_generation`, `outreach`, `conversion`, `pricing`, `fulfillment`, `distribution`, `retention`, `analytics`, `operations`, `other`)

**Core tables:**
- [ ] `submissions` — includes `retry_count INTEGER NOT NULL DEFAULT 0` (see Section 6.3 for stuck job recovery with max retries)
- [ ] `source_documents` — raw transcripts and source content (all source material stored locally — no external ProcessVault dependency)
- [ ] `rate_limits` — configurable per-source limits with defaults (human: 10/hour, automation: 50/hour)
- [ ] `idea_models` — video_id stored as a local reference matching source_documents
- [ ] `claimed_process_steps` — unique constraint on `(idea_model_id, step_number)`
- [ ] `claimed_metrics` — unique constraint on `(idea_model_id, metric_name)`
- [ ] `tools_mentioned` — unique constraint on `(idea_model_id, tool_name)`
- [ ] `assumptions` — indexes on idea_model and risk_level
- [ ] `category_tags` — unique constraint on `(idea_model_id, tag)`

**System-wide tables:**
- [ ] `api_calls_log` — cost/token tracking across all pipeline stages
- [ ] `audit_log` — state transitions, human decisions, and significant events across all stages (satisfies TechStack requirement: "every decision is logged in audit_log")
- [ ] `n8n_workflow_runs` — links pipeline steps to n8n execution IDs for auditability

**All indexes** as defined in `postgres-design.sql` (partial unique index on `submissions.url`, etc.)

### 1.3 Migrations with embedded seed data (Drizzle Kit)

- [ ] Configure `drizzle.config.ts` at the `web/` project root:
  ```ts
  import { defineConfig } from 'drizzle-kit';
  export default defineConfig({
    schema: './src/lib/db/schema.ts',
    out: './drizzle/migrations',
    dialect: 'postgresql',
    dbCredentials: { url: process.env.DATABASE_URL! },
  });
  ```
- [ ] Generate the initial migration from the Drizzle schema: `npx drizzle-kit generate`
- [ ] **Embed seed data in the initial migration** — after generating, edit the migration SQL to include INSERT statements for lookup tables (`business_model_types`, `submission_sources`, `step_categories`, `rate_limits`). This data is structural — the application breaks without it, so it must be part of the migration, not a separate step that can be forgotten.
  > **Why not a separate seed script?** Lookup table seed data is not optional test data — it is referential integrity data. Foreign keys in `idea_models.business_model_type`, `submissions.source`, and `claimed_process_steps.category` point to these rows. If seed data is a separate step, a developer who runs `db:migrate` without `db:seed` gets an application that crashes on the first INSERT.
- [ ] Apply the migration: `npx drizzle-kit migrate`
- [ ] Optionally, create a `src/lib/db/seed-dev.ts` script for development-only test data (sample submissions, mock idea models for UI testing) — run with `npx tsx src/lib/db/seed-dev.ts`. This is NOT required for the application to function.
- [ ] Add npm scripts for convenience:
  ```json
  "db:generate": "drizzle-kit generate",
  "db:migrate": "drizzle-kit migrate",
  "db:seed-dev": "tsx src/lib/db/seed-dev.ts",
  "db:reset": "tsx src/lib/db/reset.ts"
  ```
- [ ] Create `src/lib/db/reset.ts` — a script that drops and recreates the database, applies migrations. Gate behind `NODE_ENV !== 'production'` to prevent accidental production use:
  ```ts
  if (process.env.NODE_ENV === 'production') {
    console.error('FATAL: db:reset is disabled in production.');
    process.exit(1);
  }
  // ... drop, create, migrate
  ```

> **Why migrations from day one?** Without versioned migrations, schema changes during development become ad-hoc `ALTER TABLE` commands that are impossible to reproduce. Drizzle Kit tracks the schema in `src/lib/db/schema.ts` and generates SQL migration files in `drizzle/migrations/`. To change the schema: edit `schema.ts`, run `db:generate`, review the SQL, run `db:migrate`.

### 1.4 Verify database

- [ ] Run `\dt` on `AutonomousBusiness` and confirm all 15 tables exist: `business_model_types`, `submission_sources`, `step_categories`, `submissions`, `source_documents`, `rate_limits`, `idea_models`, `claimed_process_steps`, `claimed_metrics`, `tools_mentioned`, `assumptions`, `category_tags`, `api_calls_log`, `audit_log`, `n8n_workflow_runs`
- [ ] Verify seed data: `SELECT * FROM business_model_types;` returns 8 rows
- [ ] Verify seed data: `SELECT * FROM submission_sources;` returns 2 rows
- [ ] Verify seed data: `SELECT * FROM step_categories;` returns 15 rows
- [ ] Verify seed data: `SELECT * FROM rate_limits;` returns 2 rows (human: 10/hour, automation: 50/hour)
- [ ] Verify `audit_log` and `n8n_workflow_runs` tables exist (empty is expected — they will be populated when events occur)
- [ ] Test a sample insert into `submissions` and confirm it succeeds
- [ ] Test the duplicate URL constraint by inserting the same URL twice — second should fail
- [ ] Test the duplicate URL constraint by inserting a URL with status `rejected`, then inserting it again — should succeed (re-submission allowed)

---

## 2. Next.js Project Scaffolding

### 2.1 Initialize the project

- [ ] Create a new Next.js project in the `web/` subfolder (App Router, TypeScript, `src/` directory, no import alias):
  ```bash
  npx create-next-app@latest web --typescript --app --src-dir --tailwind --eslint --no-import-alias
  ```
- [ ] The `.gitignore` inside `web/` should exclude at minimum: `.env.local`, `.env*.local`, `node_modules/`, `.next/`, `drizzle/meta/`
- [ ] Install core dependencies:
  ```bash
  cd web && npm install drizzle-orm postgres zod drizzle-zod
  npm install -D drizzle-kit tsx vitest @testing-library/react @testing-library/jest-dom
  ```
  - `drizzle-orm` + `postgres` (via `postgres` driver) — direct Postgres access to `supabase-db`
  - `drizzle-kit` — schema migrations and introspection CLI
  - `drizzle-zod` — auto-generates Zod schemas from Drizzle table definitions (avoids maintaining two parallel schema definitions)
  - `zod` — schema validation for all structured data
  - `vitest` — test framework

  > **Why Drizzle instead of `@supabase/supabase-js`?** The `supabase-db` container is a raw Postgres instance. The Supabase JS client requires PostgREST, which is not configured for the new `AutonomousBusiness` database. Drizzle gives us typed queries, native transaction support (required for `FOR UPDATE SKIP LOCKED`), and migration tooling — all over a direct Postgres connection.

- [ ] Install UI library dependencies:
  - `shadcn/ui` — component library (init with `npx shadcn@latest init`)
- [ ] Configure `next.config.ts` with any required environment variable references
- [ ] Create `.env.local` with values:
  ```
  DATABASE_URL=postgresql://postgres.local-pooler:<password>@localhost:6543/AutonomousBusiness
  N8N_WEBHOOK_BASE_URL=http://localhost:5678
  N8N_WEBHOOK_SECRET=<shared-secret-for-n8n-webhook-auth>
  ```
  > **Connection string note:** The Supavisor pooler requires the tenant-prefixed username `postgres.local-pooler`. Plain `postgres` fails with "Tenant or user not found." Port 6543 is session mode — preferred for Drizzle's `postgres` driver which uses the extended query protocol.
- [ ] Create `.env.example` with the same keys (no values) for documentation

### 2.2 Database client setup (Drizzle ORM)

- [ ] Create `src/lib/db/connection.ts` — Postgres connection pool using `DATABASE_URL` env var
  ```ts
  // Uses the `postgres` driver (not pg) for Drizzle
  import { drizzle } from 'drizzle-orm/postgres-js';
  import postgres from 'postgres';
  const client = postgres(process.env.DATABASE_URL!);
  export const db = drizzle(client);
  ```
- [ ] `src/lib/db/schema.ts` was already created in Section 1.2 — verify it imports correctly from `connection.ts`
- [ ] Verify connection: write a small test that queries `SELECT 1` from `AutonomousBusiness`

> **Note:** Drizzle is server-side only. All database access happens in Next.js API routes and server components — never in client components. No `NEXT_PUBLIC_*` database env vars are needed.

### 2.3 Database types and Zod schemas

- [ ] TypeScript types are auto-inferred from the Drizzle schema (`src/lib/db/schema.ts`) — use `typeof table.$inferSelect` and `typeof table.$inferInsert` for each table
- [ ] Use `drizzle-zod` to auto-generate base Zod schemas from Drizzle table definitions where possible (avoids maintaining two parallel schema definitions). Extend/refine the generated schemas for API-specific validation:
  - `submissionInsertSchema` — auto-generated from Drizzle, refined for API input validation
  - `ideaModelSchema` — validates a single IdeaModel from the n8n extraction response (custom, not auto-generated — the extraction response shape differs from the DB table shape)
  - `extractionResponseSchema` — validates the full extraction response (`{ idea_models: IdeaModel[] }`)
  - `claimedProcessStepSchema` — validates individual process steps from extraction output
  - `claimedMetricSchema` — validates individual metrics from extraction output
  - `assumptionSchema` — validates individual assumptions from extraction output
- [ ] Create a `SubmissionInput` Zod schema for the API endpoint (validates `{ url, source, annotations?: string }`) — annotations is optional free text, not an array

### 2.4 Vitest setup

- [ ] Create `web/vitest.config.ts`:
  ```ts
  import { defineConfig } from 'vitest/config';
  import path from 'path';

  export default defineConfig({
    test: {
      environment: 'node',
      globals: true,
    },
    resolve: {
      alias: {
        '@': path.resolve(__dirname, './src'),
      },
    },
  });
  ```
- [ ] Add npm script: `"test": "vitest", "test:run": "vitest run"`
- [ ] Write an initial smoke test (e.g., Zod schema validation tests) to confirm vitest is working

---

## 3. Submission API Endpoint

### 3.1 API route: `POST /api/submissions`

- [ ] Define a standard error response contract used by all API endpoints:
  ```ts
  // src/lib/api/errors.ts
  interface ApiErrorResponse {
    error: {
      code: string;       // machine-readable: 'INVALID_URL', 'DUPLICATE_URL', 'RATE_LIMITED', etc.
      message: string;    // human-readable explanation
      details?: Record<string, unknown>; // optional: existing submission ID for DUPLICATE_URL, retry-after for RATE_LIMITED, etc.
    }
  }
  ```
- [ ] Create `src/app/api/submissions/route.ts`
- [ ] Parse and validate request body with `SubmissionInput` Zod schema
- [ ] Implement pre-processing validation checks:
  - [ ] **URL format** — valid URL matching supported patterns (`youtube.com`, `youtu.be`; others later)
  - [ ] **Duplicate check** — query `submissions` table for existing active submissions with the same URL
  - [ ] **Source reachable** — source-type-specific check per `01-INGEST.md` Source Reachability section:
    - [ ] YouTube: `GET https://www.youtube.com/oembed?url={url}&format=json` — 404 = unavailable, 200 = valid (also extracts title + channel name for free)
    - [ ] Blog/Web: HTTP HEAD with 5s timeout, follow redirects, accept 200–299
    - [ ] Reddit: `GET https://www.reddit.com/oembed?url={url}` or HTTP HEAD
    - [ ] Other: HTTP HEAD with 5s timeout as fallback
  - [ ] **Rate limit** — check submitter has not exceeded submission cap by querying the `rate_limits` table (configurable per source; defaults: 10/hour for humans, 50/hour for automation)
    > **Known limitation:** There is a TOCTOU race condition between the rate limit SELECT and the subsequent INSERT. Under low MVP volume this is acceptable — two simultaneous requests from the same submitter could both pass the check. For production, use an advisory lock or serializable isolation for the validation + insert pair.
- [ ] Return appropriate error responses using the standard `ApiErrorResponse` shape for each validation failure (`INVALID_URL`, `DUPLICATE_URL`, `SOURCE_UNAVAILABLE`, `RATE_LIMITED`)
- [ ] On validation success:
  - [ ] Insert a row into `submissions` with status `queued`
  - [ ] Call the n8n INGEST webhook to trigger processing (see Section 6)
  - [ ] Return `201 Created` with the submission ID and status

### 3.2 API route: `GET /api/submissions`

- [ ] Create endpoint to list submissions with optional status filter
- [ ] Support pagination (offset/limit)
- [ ] Return submission records with basic info (id, url, status, submitted_at)

### 3.3 API route: `GET /api/submissions/[id]`

- [ ] Create endpoint to get a single submission with all its IdeaModels (if any exist)
- [ ] Join to `idea_models` (1:N) and child tables to return the complete structured data for each idea
- [ ] Include `idea_number` and `total_ideas_in_source` in the response

### 3.4 API route: `POST /api/submissions/[id]/review`

- [ ] Create endpoint for human review of automation submissions
- [ ] Accept `{ action: 'approve' | 'reject', reason?: string }`
- [ ] Update submission status from `pending_review` → `approved` or `rejected`
- [ ] Record `reviewed_at` and `reviewed_by`
- [ ] Log the review decision to `audit_log` (event_type: `review_decision`, actor: reviewer identity)

### 3.5 API route: `POST /api/submissions/[id]/reprocess`

- [ ] Create endpoint to manually re-trigger processing for stuck or failed submissions
- [ ] Only allow reprocessing when status is `failed` or `processing` (reject with 409 Conflict otherwise)
- [ ] Reset submission: status → `queued`, clear `processing_started_at` and `processing_worker_id`, do NOT reset `retry_count` (preserves the retry history)
- [ ] Call the n8n INGEST webhook to re-trigger processing
- [ ] Log the reprocess action to `audit_log` (event_type: `manual_reprocess`)

### 3.6 API route: `POST /api/submissions/[id]/callback` (n8n result callback)

- [ ] Create endpoint for n8n to post extraction results back to Next.js
- [ ] Accept the completed extraction payload (transcript metadata + IdeaModel JSON)
- [ ] Validate the extraction response against `extractionResponseSchema` Zod schema
- [ ] Persist each IdeaModel to `AutonomousBusiness` (loop over the `idea_models` array — may be 1 or many):
  - Insert into `idea_models` with sequential `idea_number` (1-indexed) and `total_ideas_in_source`
  - Insert into `claimed_process_steps` (all steps for this idea)
  - Insert into `claimed_metrics` (all metrics for this idea)
  - Insert into `tools_mentioned` (all tools for this idea)
  - Insert into `assumptions` (all assumptions for this idea)
  - Insert into `category_tags` (all tags for this idea)
- [ ] Determine gate behavior:
  - Join to `submission_sources` to check `requires_review`
  - If `requires_review = false` → set status to `ingested`
  - If `requires_review = true` → set status to `pending_review`
- [ ] On extraction failure (n8n reports error): set status to `failed`, set `status_reason`
- [ ] Log status transitions to `audit_log`
- [ ] Return 200 with confirmation

> **Why a callback endpoint?** n8n handles the heavy lifting (transcript extraction + LLM call) asynchronously. When it finishes, it POSTs the results here. This keeps all Drizzle ORM / DB persistence logic in Next.js (single source of truth for data layer) while n8n focuses on orchestration and external tool execution.

---

## 4. n8n INGEST Workflow (Core Pipeline)

> **Architecture change from original plan:** n8n is the core processing engine, not an optional add-on. The Next.js app handles validation, persistence, and UI. n8n handles transcript extraction and LLM extraction via SSH Execute Command nodes on the host machine.

### 4.1 Workflow overview

```
┌─────────────────────────────────────────────────────────────────────────┐
│  n8n Workflow: "Phase 01 — INGEST"                                      │
│                                                                         │
│  Webhook ──► Postgres: ──► SSH: yt-dlp ──► Postgres: ──► SSH: claude  │
│  (trigger)   fetch         (transcript)     persist       (extraction) │
│              submission                     transcript                  │
│                                                                         │
│          ──► Code: parse ──► HTTP: callback ──► Log n8n ──► End        │
│              JSON result      to Next.js        execution               │
│                                                                         │
│  Error handler: update submission status = 'failed' + audit_log         │
└─────────────────────────────────────────────────────────────────────────┘
```

### 4.2 Create the n8n workflow

- [ ] Create a new n8n workflow: **"Phase 01 — INGEST"**
- [ ] **Node 1: Webhook trigger**
  - [ ] Method: POST
  - [ ] Path: `/ingest`
  - [ ] Expects body: `{ submission_id: string, url: string, source: string, annotations?: string }`
  - [ ] Optional: verify a shared secret header (`X-Webhook-Secret`) to prevent unauthorized calls
  - [ ] Full URL will be: `http://localhost:5678/webhook/ingest` (or `/webhook-test/ingest` during development)

- [ ] **Node 2: Postgres — Fetch submission details**
  - [ ] Query `AutonomousBusiness.submissions` for the submission by ID
  - [ ] Update status to `processing`, set `processing_started_at = now()`, `processing_worker_id = 'n8n'`
  - [ ] Log status transition to `audit_log`

- [ ] **Node 3: SSH — Extract YouTube metadata + transcript (yt-dlp)**
  - [ ] Use the existing SSH credential (`id: 9mMCPfH4EiQ4Ky5l`)
  - [ ] Command to extract metadata:
    ```bash
    python -m yt_dlp --skip-download --print "%(id)s|||%(title)s|||%(channel)s|||%(upload_date)s|||%(duration)s" "{{url}}"
    ```
  - [ ] Command to extract transcript (output to stdout as SRT):
    ```bash
    python -m yt_dlp --skip-download --write-auto-sub --sub-lang en --sub-format srt --print-to-file "%(subtitles.en.ext)s" - "{{url}}" 2>/dev/null || python -m yt_dlp --skip-download --write-auto-sub --sub-lang "en.*" --sub-format srt -o - "{{url}}"
    ```
    > **Note:** The exact yt-dlp flags for piping subtitles to stdout may need adjustment during implementation. An alternative approach is to write to a temp file and read it back. Test with a real video during development.
  - [ ] Parse the stdout output in a Code node following this SSH node

- [ ] **Node 4: Code — Parse yt-dlp output**
  - [ ] Split metadata fields by `|||` delimiter
  - [ ] Extract: `video_id`, `title`, `channel_name`, `upload_date`, `duration`
  - [ ] Clean the SRT transcript into plain text with timestamps

- [ ] **Node 5: Postgres — Persist raw transcript to `source_documents`**
  - [ ] Insert into `AutonomousBusiness.source_documents`:
    - `submission_id`, `video_id`, `title`, `channel_name`, `source_type = 'youtube_video'`
    - `raw_content` = full transcript text
    - `content_format = 'srt'`
    - `metadata` = JSONB with duration, upload_date, etc.
  - [ ] Log to `api_calls_log` (service: `yt-dlp`, operation: `transcript_extraction`, cost: 0)

- [ ] **Node 6: Code — Build extraction prompt**
  - [ ] Load the system prompt from `idea-model-extraction-prompt.md` (store as a text field in the workflow or read from the shared data mount at `/data/shared/`)
  - [ ] Inject source metadata into the `{{source_*}}` placeholders:
    - `{{source_url}}` = submission URL
    - `{{source_creator}}` = channel name from yt-dlp
    - `{{source_published_date}}` = upload date from yt-dlp
    - `{{source_type}}` = `youtube_video`
  - [ ] Inject `{{annotations}}` = submission annotations (or "None provided")
  - [ ] Append the transcript text as the content to analyze
  - [ ] Escape the prompt for shell safety (the prompt will be passed to Claude CLI via SSH)

- [ ] **Node 7: SSH — Claude CLI extraction**
  - [ ] Use the existing SSH credential
  - [ ] Command:
    ```bash
    claude -p "<escaped_extraction_prompt>" --output-format json
    ```
  - [ ] Set a reasonable timeout (Claude extraction may take 30–120 seconds depending on transcript length)
  - [ ] The `cwd` should be set to the project directory or a temp directory

- [ ] **Node 8: Code — Parse Claude CLI output**
  - [ ] Parse the `stdout` as JSON (Claude CLI `--output-format json` returns `{ result: "..." }`)
  - [ ] Extract the inner `result` field which contains the IdeaModel JSON string
  - [ ] Parse the IdeaModel JSON
  - [ ] Validate structure (array of idea_models, each with required fields)
  - [ ] Handle parse failures: set an error flag for the error handler

- [ ] **Node 9: HTTP Request — Callback to Next.js**
  - [ ] POST to `http://host.docker.internal:3000/api/submissions/{{submission_id}}/callback`
    > **Note:** From inside the n8n Docker container, `localhost` refers to the container itself. Use `host.docker.internal` to reach the host machine where Next.js runs. Verify this works on your Docker setup; alternatives include using the host IP or a Docker network alias.
  - [ ] Body:
    ```json
    {
      "submission_id": "...",
      "video_id": "...",
      "source_document_id": "...",
      "extraction_result": { "idea_models": [...] },
      "metadata": { "transcript_duration_ms": ..., "extraction_duration_ms": ... }
    }
    ```
  - [ ] Next.js callback endpoint (Section 3.6) handles validation, persistence, and status updates

- [ ] **Node 10: Postgres — Log n8n execution**
  - [ ] Insert into `n8n_workflow_runs` with the n8n execution ID, workflow ID, submission_id, stage = `ingest`, status = `success`

- [ ] **Error handler branch:**
  - [ ] On any node failure, catch the error
  - [ ] Update `submissions` set status = `failed`, `status_reason` = error message, `processing_completed_at = now()`
  - [ ] Log to `audit_log` (event_type: `status_change`, old: `processing`, new: `failed`)
  - [ ] Log to `n8n_workflow_runs` with status = `error`, `error_message` = details

### 4.3 Transcript extraction — Supadata fallback

- [ ] **Tier 1: yt-dlp** (free) — primary, implemented in Node 3 above
- [ ] **Tier 2: Supadata API** (paid fallback) — if yt-dlp fails to extract subtitles:
  - [ ] Add a conditional branch after Node 3: if transcript is empty/error, route to Supadata
  - [ ] HTTP Request node: call Supadata transcript API with the video URL
  - [ ] Parse Supadata response into the same clean transcript format
  - [ ] Log to `api_calls_log` (service: `supadata`, operation: `transcript_extraction`, cost: per-call rate)
- [ ] **On both tiers failing:** route to error handler, set `status_reason = 'TRANSCRIPT_UNAVAILABLE'`

> **Whisper (Tier 3) is deferred to post-MVP.** yt-dlp + Supadata covers the vast majority of YouTube videos with captions. Whisper requires audio download + transcription infrastructure.

### 4.4 Stuck job recovery

- [ ] Create a separate n8n workflow: **"INGEST — Stuck Job Recovery"**
- [ ] **Trigger:** Schedule node, runs every 5 minutes
- [ ] **Step 1: Postgres** — Permanently fail submissions that exceeded max retries (3):
  ```sql
  UPDATE submissions
  SET status = 'failed',
      status_reason = 'MAX_RETRIES_EXCEEDED',
      processing_completed_at = now()
  WHERE status = 'processing'
    AND processing_started_at < now() - interval '15 minutes'
    AND retry_count >= 3
  RETURNING id;
  ```
- [ ] **Step 2: Postgres** — Reset remaining stuck submissions back to queued:
  ```sql
  UPDATE submissions
  SET status = 'queued',
      processing_started_at = NULL,
      processing_worker_id = NULL,
      retry_count = retry_count + 1
  WHERE status = 'processing'
    AND processing_started_at < now() - interval '15 minutes'
    AND retry_count < 3
  RETURNING id, retry_count;
  ```
- [ ] **Step 3:** For each recovered submission, log to `audit_log`
- [ ] **Step 4:** For each `MAX_RETRIES_EXCEEDED` failure, log to `audit_log` with event_type `max_retries_exceeded`

### 4.5 Webhook trigger from Next.js

When Next.js inserts a `queued` submission (Section 3.1) or reprocesses one (Section 3.5), it triggers the n8n workflow:

```ts
// src/lib/n8n/trigger.ts
export async function triggerIngestWorkflow(submission: {
  id: string;
  url: string;
  source: string;
  annotations?: string;
}) {
  const webhookUrl = `${process.env.N8N_WEBHOOK_BASE_URL}/webhook/ingest`;
  await fetch(webhookUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Webhook-Secret': process.env.N8N_WEBHOOK_SECRET!,
    },
    body: JSON.stringify(submission),
  });
}
```

- [ ] Create `src/lib/n8n/trigger.ts` with the function above
- [ ] Call `triggerIngestWorkflow()` from `POST /api/submissions` after inserting the submission
- [ ] Call `triggerIngestWorkflow()` from `POST /api/submissions/[id]/reprocess` after resetting the submission
- [ ] Handle webhook call failure gracefully — the submission stays `queued` and the stuck job recovery will eventually pick it up, or the user can manually reprocess

---

## 5. LLM Extraction — Prompt & Response Handling

> **Note:** The LLM call itself is executed by n8n via `claude -p "..." --output-format json` over SSH (Section 4, Node 7). This section covers the prompt construction and response validation that happen around that call.

### 5.1 Extraction prompt

- [ ] The extraction prompt template lives in `idea-model-extraction-prompt.md` (already written in `01-Ingest/`)
- [ ] The n8n Code node (Section 4, Node 6) assembles the full prompt by:
  - Loading the template text
  - Replacing `{{source_url}}`, `{{source_creator}}`, `{{source_published_date}}`, `{{source_type}}` with yt-dlp metadata
  - Replacing `{{annotations}}` with submission annotations or "None provided"
  - Appending the transcript text
- [ ] The assembled prompt is passed to `claude -p` as a single string

### 5.2 Response parsing (in n8n Code node)

- [ ] Claude CLI `--output-format json` returns: `{ "type": "result", "result": "<text>" }`
- [ ] The `result` field contains the raw IdeaModel JSON (no markdown fences — the extraction prompt instructs "Do not include markdown code fences")
- [ ] Parse `result` as JSON → should match `{ "idea_models": [...] }`
- [ ] If parse fails: attempt to extract JSON from within markdown fences (LLMs sometimes ignore instructions), then retry parse

### 5.3 Response validation (in Next.js callback endpoint)

- [ ] The callback endpoint (Section 3.6) receives the parsed extraction result from n8n
- [ ] Validate against `extractionResponseSchema` Zod schema
- [ ] Handle classification confidence < 0.3 → mark submission as `unprocessable`
- [ ] Handle multiple business models detected → create one `idea_models` row per entry, each with sequential `idea_number` (1-indexed) and all sharing the same `total_ideas_in_source` count
- [ ] Handle Zod validation failure → log the raw response, attempt to coerce, or mark as `failed`
- [ ] Log the extraction call to `api_calls_log` (service: `claude_cli`, operation: `extraction`, model_version from Claude response if available, duration from n8n metadata)

---

## 6. Error Handling & Audit Logging

> **Note:** In the original plan, this was "INGEST Processing Pipeline (Orchestration)" which ran inside Next.js. That responsibility has moved to n8n (Section 4). This section covers the cross-cutting concerns.

### 6.1 Status transitions and audit logging

- [ ] Create `src/lib/audit/log.ts` — helper function to insert audit_log entries:
  ```ts
  export async function logAudit(params: {
    eventType: string;
    entityType: string;
    entityId: string;
    stage?: string;
    actor?: string;
    oldValue?: Record<string, unknown>;
    newValue?: Record<string, unknown>;
    metadata?: Record<string, unknown>;
  }) { /* insert into audit_log */ }
  ```
- [ ] Every status change on `submissions` must be logged via `logAudit()`
- [ ] The callback endpoint (Section 3.6) logs: `processing → ingested` or `processing → pending_review` or `processing → failed` or `processing → unprocessable`
- [ ] The review endpoint (Section 3.4) logs: `pending_review → approved` or `pending_review → rejected`
- [ ] The reprocess endpoint (Section 3.5) logs: `failed/processing → queued`
- [ ] n8n logs directly to `audit_log` via Postgres nodes for transitions it owns (`queued → processing`)

### 6.2 API cost tracking

- [ ] Create `src/lib/audit/api-cost.ts` — helper function to insert api_calls_log entries
- [ ] Log entries for:
  - [ ] yt-dlp transcript extraction (service: `yt-dlp`, cost: 0)
  - [ ] Supadata fallback if used (service: `supadata`, cost: per-call rate)
  - [ ] Claude CLI extraction (service: `claude_cli`, operation: `extraction`)
- [ ] n8n logs yt-dlp and Supadata calls directly via Postgres nodes
- [ ] Next.js callback endpoint logs the Claude extraction call with duration metadata from n8n

### 6.3 Concurrency notes

- [ ] n8n is the single worker for MVP — no `FOR UPDATE SKIP LOCKED` needed in the Next.js app
- [ ] n8n processes one submission at a time per workflow execution (natural serialization)
- [ ] If multiple submissions arrive simultaneously, n8n queues them via its built-in execution queue
- [ ] The `processing_worker_id` is set to `'n8n'` for all submissions processed by the n8n workflow
- [ ] Stuck job recovery (Section 4.4) handles the case where an n8n execution crashes or times out

> **Scaling note:** If throughput needs increase, the `FOR UPDATE SKIP LOCKED` pattern from `postgres-design.sql` can be introduced by having multiple n8n worker instances claim jobs. The database schema already supports this — the change would be in the n8n workflow, not the schema.

---

## 7. Web UI — Submission Form & Dashboard

### 7.1 Submission form page

- [ ] Create `src/app/submit/page.tsx` — the idea submission form
- [ ] Form fields:
  - [ ] URL input (required) — with client-side URL format validation
  - [ ] Source selector (default: `human`) — dropdown populated from `submission_sources`
  - [ ] Annotations textarea (optional) — freeform text hints
  - [ ] Submit button
- [ ] On submit: call `POST /api/submissions`
- [ ] Show success message with submission ID and link to status page
- [ ] Show validation error messages inline using the `ApiErrorResponse` shape (INVALID_URL, DUPLICATE_URL, etc.)

### 7.2 Pipeline dashboard page

- [ ] Create `src/app/dashboard/page.tsx` — lists all submissions
- [ ] Table columns: URL (truncated), Status (color-coded badge), Ideas (count of idea_models), Source, Submitted At, Actions
- [ ] Status filter tabs or dropdown (all, queued, processing, ingested, pending_review, failed)
- [ ] Click a row to navigate to the detail view
- [ ] Auto-refresh via polling (e.g., `setInterval` or SWR/React Query `refetchInterval`) — Supabase Realtime deferred to post-MVP

### 7.3 Submission detail / IdeaModel view page

- [ ] Create `src/app/submissions/[id]/page.tsx` — single submission detail
- [ ] Show submission metadata (URL, source, status, timestamps)
- [ ] If IdeaModels exist, show count badge ("3 ideas extracted from this source") and list each:
  - [ ] For each IdeaModel (tabbed or accordion UI, labeled "Idea 1 of N", "Idea 2 of N", etc.):
    - [ ] Summary and classification (business model type, confidence, time sensitivity)
    - [ ] Claimed process steps (numbered list with categories, citations, confidence scores)
    - [ ] Claimed metrics (table with metric name, value, citation)
    - [ ] Tools mentioned (tag list)
    - [ ] Assumptions (cards with risk level badges)
    - [ ] Category tags
- [ ] If status is `pending_review`, show Approve/Reject buttons (applies to the submission and all its IdeaModels)
  - [ ] Approve button → calls `POST /api/submissions/[id]/review` with `action: 'approve'`
  - [ ] Reject button → shows reason textarea, then calls review endpoint with `action: 'reject'`
- [ ] **Reprocess button** — for submissions stuck in `failed` or `processing` status, show a "Reprocess" button that resets the submission to `queued` and re-triggers processing. This provides immediate recovery during development without waiting for the 15-minute stuck job detection window.
  - [ ] Calls `POST /api/submissions/[id]/reprocess` (resets status to `queued`, clears `processing_started_at`/`processing_worker_id`, does NOT reset `retry_count`)
  - [ ] Only visible when status is `failed` or `processing`

### 7.4 Layout and navigation

- [ ] Create `src/app/layout.tsx` with sidebar or top nav:
  - [ ] "Submit Idea" link → `/submit`
  - [ ] "Dashboard" link → `/dashboard`
- [ ] Apply shadcn/ui theme and Tailwind styling
- [ ] Responsive layout (works on desktop and tablet)

---

## 8. End-to-End Testing & Audit Verification

### 8.1 Automated tests (vitest)

- [ ] **Zod schema tests** — validate that extraction response schemas accept valid IdeaModel JSON and reject malformed input
- [ ] **Submission validation tests** — test URL format validation, duplicate detection logic, rate limit logic
- [ ] **Callback endpoint tests** — test that the callback correctly persists IdeaModels to all child tables
- [ ] **Audit log tests** — verify that status transitions produce correct audit_log entries

### 8.2 Manual smoke test

- [ ] Submit a real YouTube business idea video URL through the web form
- [ ] Verify the submission appears on the dashboard with status `queued`
- [ ] Verify the n8n workflow triggers and runs to completion
- [ ] Verify the transcript is extracted and persisted to `AutonomousBusiness.source_documents`
- [ ] Verify Claude CLI is called via n8n SSH and returns a valid IdeaModel JSON
- [ ] Verify the IdeaModel is persisted to all `AutonomousBusiness` tables via the callback
- [ ] Verify the submission status transitions to `ingested`
- [ ] Verify the IdeaModel detail page displays all extracted data correctly

### 8.3 Edge case tests

- [ ] Submit an invalid URL → verify `INVALID_URL` error
- [ ] Submit a duplicate URL → verify `DUPLICATE_URL` error
- [ ] Submit a deleted/private video URL → verify `SOURCE_UNAVAILABLE` error
- [ ] Submit a non-business video (e.g., music video) → verify classification confidence < 0.3 → `unprocessable`
- [ ] Submit via automation source → verify status becomes `pending_review`
- [ ] Approve a `pending_review` submission → verify status becomes `approved`
- [ ] Reject a `pending_review` submission → verify status becomes `rejected`, reason logged
- [ ] Re-submit a previously rejected URL → verify it is accepted (duplicate check allows re-submission)
- [ ] Submit a multi-idea video (e.g., "5 side hustles") → verify multiple `idea_models` rows created with sequential `idea_number` values and correct `total_ideas_in_source`
- [ ] Verify the detail page shows all extracted ideas with tabbed/accordion navigation

### 8.4 API cost verification

- [ ] After a successful ingestion, query `api_calls_log` for the submission
- [ ] Verify entries exist for:
  - [ ] Transcript extraction (yt-dlp or Supadata)
  - [ ] Claude CLI extraction (duration recorded)
- [ ] Verify `estimated_cost_usd` is populated and reasonable

### 8.5 Audit log verification

- [ ] After a successful ingestion, query `audit_log` for the submission's entity_id
- [ ] Verify status transition entries exist: `queued` → `processing` → `ingested`
- [ ] Verify each entry includes the correct `old_value` and `new_value` JSONB
- [ ] Submit an automation source URL, approve it, and verify `audit_log` records the review decision with `actor` = the reviewer identity

### 8.6 Retry and stuck job recovery verification

- [ ] Manually set a submission to `processing` with `processing_started_at` 20 minutes in the past and `retry_count = 0`
- [ ] Trigger the stuck job recovery n8n workflow manually (or wait for the 5-minute schedule)
- [ ] Verify the submission is reset to `queued` with `retry_count = 1`
- [ ] Repeat until `retry_count = 3`, then trigger recovery again
- [ ] Verify the submission is set to `failed` with `status_reason = 'MAX_RETRIES_EXCEEDED'`

---

## 9. Production Readiness (Post-MVP)

> Note: `audit_log` and `n8n_workflow_runs` tables were created in the initial migration (Section 1) to avoid schema changes later.

These items are not required for the first working version but should be addressed before scaling:

- [ ] Add Supabase Row Level Security (RLS) policies to all tables
- [ ] Add API authentication (Supabase Auth or API key)
- [ ] Set up Supabase Realtime subscriptions for live dashboard updates
- [ ] Add Telegram bot as a submission channel (calls the same API)
- [ ] Add playlist/batch submission support (`submission_batches` table)
- [ ] Add non-YouTube source acquisition (blog posts, Reddit, podcasts)
- [ ] Add Whisper fallback transcription (Tier 3) for videos without captions
- [ ] Add monitoring/alerting for failed submissions
- [ ] Add budget guardrails (max API spend per submission / per day)
- [ ] Implement `FOR UPDATE SKIP LOCKED` for multi-worker n8n scaling
- [ ] Add webhook authentication (HMAC signature verification between Next.js and n8n)

---

## Summary — Build Order

| Phase | What | Depends On |
|-------|------|------------|
| **1** | Database setup (Drizzle schema + migration with embedded seeds) | Supabase running |
| **2** | Next.js project in `web/` + Drizzle ORM + connection + vitest | Database exists |
| **3** | Submission API endpoints + error contract + callback endpoint | Project + DB types |
| **4** | n8n INGEST workflow (yt-dlp transcript + Claude CLI extraction + callback) | SSH credential, yt-dlp, Claude CLI, Section 3 callback |
| **5** | Extraction prompt assembly + response validation | Sections 3 + 4 |
| **6** | Error handling + audit logging helpers | Sections 3–5 |
| **7** | Web UI (form + dashboard + detail + reprocess button) | API endpoints working |
| **8** | End-to-end testing + audit verification | Sections 4–7 complete |
| **9** | Production readiness | Everything above |

> **Estimated first working demo:** Completing sections 1–5 and 7.1 gives you a functional submission form that triggers n8n to process a YouTube URL end-to-end and persist a structured IdeaModel. The dashboard and detail view (7.2–7.3) make the results visible.
