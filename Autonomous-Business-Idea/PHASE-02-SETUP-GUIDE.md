# Phase 02 — ANALYZE Pipeline Setup Guide

> How to set up and use the ANALYZE phase, which compares each IdeaModel against a business process reference framework and produces a prioritized Gap Report.

---

## Table of Contents

1. [Prerequisites](#1-prerequisites)
2. [Database Migration](#2-database-migration)
3. [n8n Workflow: Phase 02 — ANALYZE](#3-n8n-workflow-phase-02--analyze)
4. [n8n Workflow: Stuck Job Recovery](#4-n8n-workflow-stuck-job-recovery)
5. [How Analysis Gets Triggered](#5-how-analysis-gets-triggered)
6. [Manual Triggering (API)](#6-manual-triggering-api)
7. [Manual Triggering (UI)](#7-manual-triggering-ui)
8. [Viewing Results](#8-viewing-results)
9. [API Reference](#9-api-reference)
10. [Troubleshooting](#10-troubleshooting)

---

## 1. Prerequisites

Everything from the Phase 01 Setup Guide must be working:

- Docker stack running (supabase-db, n8n, etc.)
- Next.js app running on http://localhost:3000
- Phase 01 INGEST workflow active in n8n
- Host scripts (`C:\scripts\claude-extract.sh`) working
- At least one ingested submission with IdeaModels in the database

**Verify you have IdeaModels to analyze:**

```bash
docker exec supabase-db psql -U postgres -d AutonomousBusiness -c \
  "SELECT id, business_model_type, analyze_status FROM idea_models LIMIT 10;"
```

If `analyze_status` column doesn't exist, you need to run the Phase 02 migration first (Step 2).

---

## 2. Database Migration

Phase 02 adds new tables and columns. From the `web/` directory:

```bash
cd C:\Projects\Autonomous-Business-Idea-Testing-Agent\web

# Load environment variables (drizzle-kit doesn't read .env.local automatically)
export $(grep -v '^#' .env.local | xargs)

# Apply the migration
npx drizzle-kit migrate
```

### What the migration creates

**New enums:**
- `analyze_status` — `pending`, `queued`, `processing`, `completed`, `failed`
- `gap_researchability` — `high`, `medium`, `low`, `experiment_only`
- `gap_status` — `open`, `researched`, `partially_researched`, `resolved`, `unresolvable`, `requires_experimentation`
- `gap_added_by` — `agent_2` (Phase 02), `agent_7` (Phase 07 DIAGNOSE)

**New columns on `idea_models`:**
- `pipeline_stage` — tracks which phase the idea is in
- `analyze_status` — tracks the ANALYZE sub-status
- `analyze_started_at`, `analyze_completed_at` — timing
- `analyze_worker_id` — which worker is processing
- `analyze_retry_count` — for stuck job recovery
- `analyze_status_reason` — failure reason text

**New tables:**
- `gap_reports` — one per analysis run (supports re-analysis via `iteration`)
- `gaps` — individual gaps within a report (stage, description, severity, researchability)
- `gap_dependencies` — gap-to-gap dependency relationships

### Verify

```bash
docker exec supabase-db psql -U postgres -d AutonomousBusiness -c "\dt gap*"
```

Expected: `gap_reports`, `gaps`, `gap_dependencies`

```bash
docker exec supabase-db psql -U postgres -d AutonomousBusiness -c \
  "SELECT column_name FROM information_schema.columns WHERE table_name = 'idea_models' AND column_name LIKE 'analyze%';"
```

Expected: `analyze_status`, `analyze_started_at`, `analyze_completed_at`, `analyze_worker_id`, `analyze_retry_count`, `analyze_status_reason`

---

## 3. n8n Workflow: Phase 02 — ANALYZE

### Workflow Overview

**Name:** "Phase 02 — ANALYZE"
**12 nodes** — 9 on the happy path, 3 error handlers

### Connection Flow

```
Webhook (POST /webhook/analyze)
  └── Update — Processing (Postgres)
        └── Fetch IdeaModel + Children (Postgres)
              └── Build Analysis Prompt (Code)
                    └── Write Prompt File (Execute Command)
                          └── SSH — Claude CLI Gap Analysis
                                ├── Parse Claude Output (Code)
                                │     └── HTTP — Callback to Next.js
                                │           └── Log n8n Run Success (Postgres)
                                └── On Error — Update Failed (Postgres)
                                      └── On Error — Log Audit (Postgres)
                                            └── On Error — Log n8n Run (Postgres)
```

### Import the Workflow

1. Open n8n at http://localhost:5678
2. **Import from file:** Use `n8n-workflows/phase-02-analyze-workflow.json`
3. **Replace credential placeholders:** Search for `__POSTGRES_CREDENTIAL_ID__` in all Postgres nodes and replace with your actual credential ID

### Find Your Postgres Credential ID

```bash
docker exec n8n_supabase_4e5f11ea_n8n-postgres-1 psql -U postgres -c \
  "SELECT id, name FROM credentials_entity WHERE type = 'postgres';"
```

Use the `id` value for the credential named "AutonomousBusiness" (or whatever you named your Postgres credential that points to the AutonomousBusiness database).

### Update Credential IDs in the Workflow

In n8n, for **each Postgres node** (there are 7 of them), update the credential to your "AutonomousBusiness" postgres credential. The nodes are:

| Node | Purpose |
|------|---------|
| Update — Processing | Sets `analyze_status = 'processing'` |
| Fetch IdeaModel + Children | Fetches the full idea model with all child data |
| Log n8n Run Success | Records successful execution |
| On Error — Update Failed | Sets `analyze_status = 'failed'` on error |
| On Error — Log Audit | Audit log entry for failures |
| On Error — Log n8n Run | Records failed execution |

### Update the SSH Node

The **SSH — Claude CLI Gap Analysis** node uses the same SSH credential as Phase 01 ("Host SSH"). Ensure it's configured to connect to your Windows host machine.

The SSH command is:
```
/c/scripts/claude-extract.sh /c/host-n8n-supabase/shared/analyze_prompt_{idea_model_id}.txt
```

This reuses the same `claude-extract.sh` script from Phase 01.

### Activate the Workflow

Toggle the workflow to **Active** in n8n. The webhook endpoint will be:

```
http://localhost:5678/webhook/analyze
```

---

## 4. n8n Workflow: Stuck Job Recovery

### Import

Import `n8n-workflows/phase-02-stuck-job-recovery.json` into n8n.

### What It Does

Runs every **5 minutes** and:

1. **Permanently fails** any idea model stuck in `processing` for >15 minutes with `analyze_retry_count >= 3` (sets `analyze_status = 'failed'`, reason = `MAX_RETRIES_EXCEEDED`)
2. **Resets** remaining stuck jobs back to `queued` and increments `analyze_retry_count`
3. **Logs** both events to `audit_log`

### Configure

Same as above — replace `__POSTGRES_CREDENTIAL_ID__` in all 4 Postgres nodes with your credential ID.

### Activate

Toggle to **Active**. You'll see it fire every 5 minutes in the n8n execution log.

---

## 5. How Analysis Gets Triggered

There are **three ways** analysis starts:

### A. Automatic — After INGEST (Human Source)

When a submission from a **human** source completes ingestion (`status = 'ingested'`), the ingest callback automatically:
1. Sets each IdeaModel's `analyze_status = 'queued'`
2. Fires POST to `/webhook/analyze` for each IdeaModel

**You don't need to do anything** — submit a YouTube URL, wait for INGEST to complete, and ANALYZE starts automatically.

### B. Automatic — After Review Approval (Automation Source)

When you **approve** a submission from an **automation** source (which requires human review before proceeding):
1. The review endpoint sets each IdeaModel's `analyze_status = 'queued'`
2. Fires POST to `/webhook/analyze` for each IdeaModel

### C. Manual — Via UI Button or API

See sections 6 and 7 below.

---

## 6. Manual Triggering (API)

### Trigger analysis for a specific IdeaModel

```bash
curl -X POST http://localhost:3000/api/idea-models/{IDEA_MODEL_ID}/analyze
```

**Response (200):**
```json
{
  "id": "uuid",
  "analyzeStatus": "queued",
  "frameworkVariant": "default"
}
```

**Possible errors:**
- `404` — Idea model not found
- `409` — Already processing or already completed

### Find IdeaModel IDs

```bash
# From the database
docker exec supabase-db psql -U postgres -d AutonomousBusiness -c \
  "SELECT id, business_model_type, analyze_status FROM idea_models ORDER BY created_at DESC LIMIT 10;"

# Or from the API
curl http://localhost:3000/api/submissions/{SUBMISSION_ID}
```

---

## 7. Manual Triggering (UI)

1. Go to http://localhost:3000/dashboard
2. Click on a submission that has been ingested
3. Scroll down to the **IdeaModel cards**
4. Each card shows:
   - **Pipeline stage badge** (ingest/analyze)
   - **Analyze status badge** (pending/queued/processing/completed/failed)
5. Click the **"Run Analysis"** button on any idea model with `pending` or `failed` status
6. The button changes to show "queued" status, and processing begins

### While Processing

- The status badge updates to "processing"
- An elapsed time counter shows how long the analysis has been running
- A **staleness warning** appears after 5 minutes ("> 5m — may be stuck")
- The page auto-polls every 3 seconds while any idea model is queued or processing

### When Complete

- Status changes to "completed"
- A **Gap Report Card** appears showing:
  - Completeness score bar (0–100%)
  - Summary line: "X gaps (Y blocking, Z critical, ...)"
  - Full gaps table sorted by severity (highest first)
  - Each gap shows: stage, description, severity badge, researchability badge

---

## 8. Viewing Results

### UI — Submission Detail Page

Navigate to `/submissions/{id}`. Each IdeaModel card shows its gap report inline when analysis is complete.

### UI — Dashboard

The dashboard shows:
- **Stage column** — the furthest pipeline stage reached per submission
- **Analyzed count** — number of idea models that have completed analysis (e.g., "2 analyzed")

### API — Get Gap Report

```bash
curl http://localhost:3000/api/idea-models/{IDEA_MODEL_ID}/gap-report
```

**Response:**
```json
{
  "gapReport": {
    "id": "uuid",
    "ideaModelId": "uuid",
    "frameworkVariant": "default",
    "completenessScore": "0.35",
    "iteration": 1,
    "analysisNotes": "...",
    "createdAt": "2026-03-04T...",
    "gaps": [
      {
        "id": "uuid",
        "stage": "Market & Audience",
        "description": "No target customer segment defined...",
        "severity": 5,
        "researchability": "high",
        "status": "open",
        "addedBy": "agent_2",
        "dependencies": ["uuid-of-another-gap"]
      }
    ],
    "summary": {
      "totalGaps": 12,
      "blocking": 3,
      "critical": 4,
      "degrading": 3,
      "suboptimal": 2,
      "cosmetic": 0
    }
  }
}
```

### API — View Execution Logs

```bash
curl http://localhost:3000/api/idea-models/{IDEA_MODEL_ID}/logs
```

Returns audit log and n8n workflow run entries for this idea model.

### Database — Direct Queries

```bash
# Gap reports
docker exec supabase-db psql -U postgres -d AutonomousBusiness -c \
  "SELECT id, idea_model_id, completeness_score, iteration FROM gap_reports ORDER BY created_at DESC;"

# Gaps sorted by severity
docker exec supabase-db psql -U postgres -d AutonomousBusiness -c \
  "SELECT g.stage, g.severity, g.researchability, g.status, left(g.description, 80) FROM gaps g JOIN gap_reports gr ON g.gap_report_id = gr.id ORDER BY g.severity DESC;"

# Audit log for analyze events
docker exec supabase-db psql -U postgres -d AutonomousBusiness -c \
  "SELECT event_type, entity_id, created_at FROM audit_log WHERE stage = 'analyze' ORDER BY created_at DESC LIMIT 20;"
```

---

## 9. API Reference

| Method | Endpoint | Description |
|--------|----------|-------------|
| `POST` | `/api/idea-models/{id}/analyze` | Trigger analysis (returns 409 if already processing/completed) |
| `POST` | `/api/idea-models/{id}/analyze/callback` | n8n callback with results (called by n8n, not by you) |
| `GET` | `/api/idea-models/{id}/gap-report` | Get the latest gap report with all gaps |
| `GET` | `/api/idea-models/{id}/logs` | Get audit + execution logs for this idea model |

### Gap Severity Levels

| Score | Level | Meaning |
|-------|-------|---------|
| 5 | Blocking | Cannot proceed without resolving |
| 4 | Critical | Can start but will fail at this step |
| 3 | Degrading | Significantly impaired execution |
| 2 | Suboptimal | Reduces quality but doesn't block |
| 1 | Cosmetic | Minimal impact |

### Gap Researchability Levels

| Level | Meaning |
|-------|---------|
| `high` | Specific, well-documented; high confidence research will help |
| `medium` | Addressable via multiple sources |
| `low` | Niche or context-dependent |
| `experiment_only` | Cannot research; must test in practice |

### Framework Variants

The framework variant is automatically selected based on `business_model_type`:

| Business Model Type | Framework Variant |
|--------------------|-------------------|
| `service` | `default` |
| `physical_product` | `default_supply` |
| `digital_product` | `default` |
| `content` | `content` |
| `saas` | `saas` |
| `marketplace` | `platform` |
| `community` | `community` |
| `other` | `default` |

Each variant defines 6–12 stages that Claude evaluates the idea against.

---

## 10. Troubleshooting

### Analysis stays "queued" forever

**Symptom:** `analyze_status = 'queued'` but never moves to `processing`.

**Cause:** n8n webhook not reachable or workflow not active.

**Fix:**
1. Verify the ANALYZE workflow is **Active** in n8n (http://localhost:5678)
2. Test the webhook manually:
   ```bash
   curl -X POST http://localhost:5678/webhook/analyze \
     -H "Content-Type: application/json" \
     -H "X-Webhook-Secret: YOUR_SECRET" \
     -d '{"idea_model_id": "SOME_UUID", "framework_variant": "default"}'
   ```
3. Check n8n logs: `docker logs n8n_supabase_4e5f11ea_n8n-1 --tail 50`

### Analysis fails immediately

**Symptom:** `analyze_status = 'failed'` right after triggering.

**Check:**
```bash
docker exec supabase-db psql -U postgres -d AutonomousBusiness -c \
  "SELECT id, analyze_status_reason FROM idea_models WHERE analyze_status = 'failed';"
```

Common reasons:
- `n8n workflow error` — Check n8n execution history for the error
- `MAX_RETRIES_EXCEEDED` — Failed 3 times, check SSH/Claude CLI connectivity

### Claude CLI not responding

**Symptom:** n8n workflow hangs at the SSH node.

**Fix:**
1. Test SSH from n8n container:
   ```bash
   docker exec -it n8n_supabase_4e5f11ea_n8n-1 ssh user@host.docker.internal "echo hello"
   ```
2. Test Claude CLI on host:
   ```bash
   echo "Return JSON: {\"test\": true}" | claude --output-format json
   ```

### Stuck job recovery not working

**Symptom:** Jobs stay stuck in `processing` for >15 minutes.

**Fix:**
1. Verify the "ANALYZE — Stuck Job Recovery" workflow is **Active** in n8n
2. Check its execution history — it should fire every 5 minutes
3. Manual reset:
   ```bash
   docker exec supabase-db psql -U postgres -d AutonomousBusiness -c \
     "UPDATE idea_models SET analyze_status = 'queued', analyze_started_at = NULL, analyze_worker_id = NULL WHERE analyze_status = 'processing' AND analyze_started_at < NOW() - INTERVAL '15 minutes';"
   ```

### Re-running analysis on a completed idea model

Currently, calling `POST /api/idea-models/{id}/analyze` returns `409` if analysis is already completed. To re-run:

```bash
# Reset the status first
docker exec supabase-db psql -U postgres -d AutonomousBusiness -c \
  "UPDATE idea_models SET analyze_status = 'pending', analyze_started_at = NULL, analyze_completed_at = NULL, analyze_worker_id = NULL WHERE id = 'YOUR_IDEA_MODEL_ID';"

# Then trigger
curl -X POST http://localhost:3000/api/idea-models/YOUR_IDEA_MODEL_ID/analyze
```

The new analysis creates a new `gap_report` with `iteration = 2` (or higher). The API always returns the latest iteration.

---

## Quick Start Checklist

If Phase 01 is already running:

- [ ] Run Phase 02 database migration (`npx drizzle-kit migrate`)
- [ ] Import `phase-02-analyze-workflow.json` into n8n
- [ ] Replace `__POSTGRES_CREDENTIAL_ID__` with your actual credential ID in all Postgres nodes
- [ ] Verify SSH node uses the "Host SSH" credential
- [ ] Activate the ANALYZE workflow
- [ ] Import `phase-02-stuck-job-recovery.json` into n8n
- [ ] Replace credential IDs and activate
- [ ] Restart the Next.js dev server (`npm run dev`) to pick up new code
- [ ] Submit a new YouTube URL — INGEST will complete, then ANALYZE starts automatically
- [ ] Or click "Run Analysis" on any existing idea model in the submission detail page
