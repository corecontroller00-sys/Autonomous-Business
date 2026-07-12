# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What This Is

An autonomous business idea testing agent: submit a YouTube URL containing a business idea and it runs through an 8-phase pipeline — INGEST → ANALYZE → RESEARCH → SYNTHESIZE → EXECUTE → MONITOR → DIAGNOSE → ITERATE — with human approval gates at key decision points.

Two halves:
- **`web/`** — Next.js 16 App Router app (TypeScript, Drizzle ORM, Postgres, Tailwind 4 + shadcn/ui). The orchestrator, API, and UI.
- **n8n** — the processing engine (NOT optional). Runs yt-dlp and the Claude CLI via SSH to the host machine. Workflow JSON exports live in `n8n-workflows/`; the Next.js app only triggers webhooks and receives callbacks.

Other top-level dirs: `docs/` (user guide + design plans in `docs/plans/`), `Autonomous-Business-Idea/` (phase specs and requirements), `_bmad/` (BMAD-Method tooling, not app code), `web/scripts/` (n8n workflow maintenance scripts).

For the full requirements, schema overview, API/page surface, autonomy rules, and development invariants, read `docs/REQUIREMENTS-AND-TECHNICAL-REFERENCE.md`.

## Commands

All commands run from `web/`:

```bash
npm run dev          # dev server on port 3001
npm run build
npm run lint         # eslint
npm test             # vitest watch mode
npm run test:run     # vitest single run
npx vitest run src/lib/orchestrator/__tests__/state-machine.test.ts   # single test file

npm run db:generate  # drizzle-kit generate (after editing schema.ts)
npm run db:migrate   # apply migrations
npm run db:seed-dev  # seed lookup tables
npm run db:reset     # wipe + re-migrate
```

Environment lives in `web/.env.local` (`DATABASE_URL`, `N8N_WEBHOOK_BASE_URL`, `N8N_WEBHOOK_SECRET`). `vitest.config.ts` loads it, and `src/lib/db/__tests__/integration.test.ts` hits the real database — Postgres must be running for the full test suite to pass.

Import alias: `@/*` → `web/src/*`.

## Architecture

### Pipeline flow

1. `POST /api/submissions` creates a row and fires an n8n webhook via `src/lib/n8n/trigger.ts` (one `trigger-<phase>.ts` per phase; webhook failure is non-fatal — stuck-job recovery or manual reprocess picks it up).
2. n8n runs yt-dlp / Claude CLI over SSH, parses output, and POSTs results back to a callback route (`/api/submissions/[id]/callback`, `/api/executions/[id]/monitor/callback`, etc.). Callbacks validate with Zod schemas in `src/lib/schemas/`.
3. The callback persists results and advances the pipeline through the orchestrator.

### Orchestrator (`src/lib/orchestrator/`)

- `state-machine.ts` — **pure deterministic function, no DB access**. Maps (state, trigger, context) → (next state, action, approval gate). States: INGESTED → ANALYZED → RESEARCHED → SYNTHESIZED → PLANNING → EXECUTING → MONITORING → DIAGNOSED, plus terminal SUCCEEDED/ABANDONED/ERRORED. Keep it pure; side effects belong in `transitions.ts`.
- Circuit breakers live in the state machine: budget cap, iteration cap, and time budget all force ABANDONED.
- Approval gates (`playbook_approval` after SYNTHESIZE, `revision_approval` after PLANNING) pause the pipeline; `gate-response.ts` handles approve/reject, and approving a playbook must create the execution log, update playbook status, AND trigger the EXECUTE workflow. `autonomy.ts` can auto-approve per policy.
- DIAGNOSED loops back: tweak/pivot → SYNTHESIZED, research_recommended → ANALYZED (this is the ITERATE phase).

### Database (`src/lib/db/`)

- Single Drizzle schema file `schema.ts` (~60 tables). Migrations generated to `web/drizzle/migrations/`.
- `connection.ts`: DATABASE_URL must point at the Supavisor **session-mode pooler (port 5432)**, never transaction mode (6543) — transaction mode corrupted multi-statement transactions and stranded zombie backends. `prepare: false` is intentional; keep it.
- INGEST uses a **process-centric model**: extraction writes to `processes`, `process_steps`, `techniques`, `decision_frameworks`, `common_mistakes`, `process_tools`, `process_metrics`, `process_assumptions`, with source-level metadata on `source_documents`. The older `idea_models` / `claimed_*` tables still exist but are no longer written to.

### n8n integration

- Workflows are edited via scripts in `web/scripts/` that write directly to n8n's Postgres — changes must update BOTH `workflow_entity` AND `workflow_history` to take effect.
- Reusable Code-node sources live in `web/scripts/n8n-nodes/` (e.g. `parse-claude-output.js` with multi-fallback JSON extraction).
- Gotchas that have caused real bugs:
  - n8n Postgres node v2: use single quotes in SQL strings, not double-escaped `''value''`.
  - Parse nodes must spread parsed JSON at the top level (`...parsed`), not nest it under a key.
  - Zod enum values in callback schemas must match the prompt instructions exactly.
  - Claude output limits: cap gap generation at 5–15 per call.
- `src/lib/n8n/phase-config.ts` / `phase-config.json` map phases to workflow IDs and scripts.

## Conventions

- Package manager: npm. Test framework: vitest.
- API routes follow the App Router pattern in `src/app/api/`; every async phase has a paired trigger route and callback route.
- All external API spend is logged (`src/lib/audit/api-cost.ts`, `api_calls_log`) and actions audited (`src/lib/audit/log.ts`).
