# Phase 01 — INGEST Pipeline Setup Guide

> Comprehensive guide to reproduce the working INGEST pipeline on a fresh Windows machine with Docker. Every gotcha is documented with symptom, root cause, and fix.

---

## Table of Contents

1. [Prerequisites](#1-prerequisites)
2. [Docker Infrastructure](#2-docker-infrastructure)
3. [Database Setup](#3-database-setup)
4. [Next.js Application](#4-nextjs-application)
5. [Host Scripts](#5-host-scripts)
6. [n8n Workflow: Phase 01 — INGEST](#6-n8n-workflow-phase-01--ingest)
7. [n8n Workflow: Stuck Job Recovery](#7-n8n-workflow-stuck-job-recovery)
8. [n8n Credentials](#8-n8n-credentials)
9. [Critical Gotchas & Solutions](#9-critical-gotchas--solutions)
10. [End-to-End Verification](#10-end-to-end-verification)
11. [Troubleshooting](#11-troubleshooting)

---

## 1. Prerequisites

### Software Requirements

| Software | Version | Verification Command |
|----------|---------|---------------------|
| Windows 11 | 10.0.26100+ | `winver` |
| Docker Desktop | Latest | `docker --version` |
| Git (with Git Bash) | Latest | `git --version` |
| Node.js | v24+ | `node --version` |
| npm | v11+ | `npm --version` |
| Python | 3.14+ | `python --version` |
| pip | Latest | `python -m pip --version` |
| Deno | Latest | `deno --version` |

### Python Packages

```bash
python -m pip install yt-dlp
```

**Verify yt-dlp:** `python -m yt_dlp --version` (should return `2026.02.21` or later)

> **Important:** yt-dlp is NOT on PATH — it must be run as `python -m yt_dlp`. The binary is not placed in `C:\Python314\Scripts\`.

### Claude CLI

Install Claude Code CLI globally:

```bash
npm install -g @anthropic-ai/claude-code
```

**Verify:** `claude --version` (should return `v2.1.63` or later)

> **Important:** The pipeline uses `claude` CLI (not the `@anthropic-ai/sdk` Node.js package). n8n calls it via SSH to the host machine, piping the prompt through stdin.

### Why Deno?

yt-dlp requires Deno as its JavaScript runtime for YouTube extraction. Without Deno installed, yt-dlp will fail to extract from YouTube with cryptic errors about JS extraction.

---

## 2. Docker Infrastructure

### Docker Compose Location

All Docker configuration lives at `C:\host-n8n-supabase\`.

### Architecture

```
┌─────────────────────────────────────────────────────────┐
│  Docker Network: supabase-network                       │
│                                                         │
│  supabase-db ──── supabase-pooler ──── supabase-kong   │
│  (Postgres)       (ports 5432,6543)    (port 8000)     │
│      │                                                  │
│      └──────── n8n-postgres ──── n8n                   │
│                (port 5439)       (port 5678)           │
│                                                         │
│  Docker Network: n8n-network                           │
│  (n8n-postgres + n8n share this network)               │
│  (n8n-postgres also on supabase-network)               │
└─────────────────────────────────────────────────────────┘
```

### docker-compose.yml

Located at `C:\host-n8n-supabase\docker-compose.yml`:

```yaml
volumes:
  n8n_storage:
  postgres_storage:

networks:
  n8n-network:
  supabase-network:

x-n8n: &service-n8n
  image: n8nio/n8n:latest
  networks: ['n8n-network']
  environment:
    - DB_TYPE=postgresdb
    - DB_POSTGRESDB_HOST=${N8N_POSTGRES_HOST}
    - DB_POSTGRESDB_PORT=${N8N_POSTGRES_PORT}
    - DB_POSTGRESDB_USER=${N8N_POSTGRES_USER}
    - DB_POSTGRESDB_PASSWORD=${N8N_POSTGRES_PASSWORD}
    - DB_POSTGRESDB_DATABASE=${N8N_POSTGRES_DB}
    - N8N_DIAGNOSTICS_ENABLED=false
    - N8N_PERSONALIZATION_ENABLED=false
    - N8N_ENCRYPTION_KEY=${N8N_ENCRYPTION_KEY}
    - N8N_USER_MANAGEMENT_JWT_SECRET=${N8N_USER_MANAGEMENT_JWT_SECRET}
    - N8N_ENFORCE_SETTINGS_FILE_PERMISSIONS=true
    - N8N_RUNNERS_ENABLED=true
    - N8N_SECURE_COOKIE=false
    - NODES_EXCLUDE=[]

services:
  postgres:
    image: postgres:16-alpine
    hostname: ${N8N_POSTGRES_HOST}
    networks:
      - n8n-network
      - supabase-network
    restart: unless-stopped
    environment:
      - POSTGRES_USER=${N8N_POSTGRES_USER}
      - POSTGRES_PASSWORD=${N8N_POSTGRES_PASSWORD}
      - POSTGRES_DB=${N8N_POSTGRES_DB}
    ports:
      - "${N8N_POSTGRES_PORT_EXTERNAL}:5432"
    volumes:
      - postgres_storage:/var/lib/postgresql/data
    healthcheck:
      test: ['CMD-SHELL', 'pg_isready -h localhost -U ${N8N_POSTGRES_USER} -d ${N8N_POSTGRES_DB}']
      interval: 5s
      timeout: 5s
      retries: 10

  n8n-import:
    <<: *service-n8n
    hostname: n8n-import
    container_name: n8n-import
    entrypoint: /bin/sh
    command:
      - "-c"
      - "n8n import:credentials --separate --input=/backup/credentials && n8n import:workflow --separate --input=/backup/workflows"
    volumes:
      - ./n8n/backup:/backup
    depends_on:
      postgres:
        condition: service_healthy

  n8n:
    <<: *service-n8n
    hostname: n8n
    container_name: n8n
    restart: unless-stopped
    ports:
      - ${N8N_PORT}:5678
    volumes:
      - n8n_storage:/home/node/.n8n
      - ./n8n/backup:/backup
      - ./shared:/data/shared        # <-- Shared volume for prompt files
    depends_on:
      postgres:
        condition: service_healthy
      n8n-import:
        condition: service_completed_successfully
    networks:
      - n8n-network
      - supabase-network              # <-- n8n on BOTH networks
    extra_hosts:
      - "host.docker.internal:host-gateway"   # <-- SSH back to host
```

### Environment Variables

Create `C:\host-n8n-supabase\.env` from `.env.example`:

```env
PROJECT_NAME=n8n_supabase_default

# n8n Postgres (internal metadata store)
N8N_POSTGRES_HOST=postgres
N8N_POSTGRES_USER=postgres
N8N_POSTGRES_DB=postgres
N8N_POSTGRES_PORT=5432
N8N_POSTGRES_PORT_EXTERNAL=5439
N8N_PORT=5678

# Generate unique values for these:
N8N_POSTGRES_PASSWORD=<GENERATE_RANDOM>
N8N_ENCRYPTION_KEY=<GENERATE_RANDOM>
N8N_USER_MANAGEMENT_JWT_SECRET=<GENERATE_RANDOM>

# Supabase credentials
POSTGRES_PASSWORD=<SUPABASE_POSTGRES_PASSWORD>
JWT_SECRET=<SUPABASE_JWT_SECRET>
ANON_KEY=<SUPABASE_ANON_KEY>
SERVICE_ROLE_KEY=<SUPABASE_SERVICE_ROLE_KEY>
DASHBOARD_USERNAME=supabase
DASHBOARD_PASSWORD=<GENERATE_RANDOM>
SECRET_KEY_BASE=<GENERATE_RANDOM>
VAULT_ENC_KEY=<32_CHAR_ENCRYPTION_KEY>
POOLER_TENANT_ID=local-pooler
```

> Actual values for an existing installation live in `C:\host-n8n-supabase\.env`.

### Key Volume Mounts

| Host Path | Container Path | Purpose |
|-----------|---------------|---------|
| `C:\host-n8n-supabase\shared` | `/data/shared` | Prompt files passed to Claude CLI |
| `C:\host-n8n-supabase\n8n\backup` | `/backup` | Workflow/credential import on startup |
| `n8n_storage` (Docker volume) | `/home/node/.n8n` | n8n internal storage |

### Key Ports

| Port | Service | Notes |
|------|---------|-------|
| 5678 | n8n | Workflow UI + webhook endpoints |
| 5432 | supabase-pooler | Transaction mode Postgres |
| 6543 | supabase-pooler | Session mode Postgres (preferred for Drizzle) |
| 5439 | n8n-postgres | n8n internal metadata DB |
| 8000 | supabase-kong | Supabase API gateway |

### Starting the Stack

```bash
cd C:\host-n8n-supabase
docker compose up -d
```

Wait for all containers to be healthy:
```bash
docker ps --format "table {{.Names}}\t{{.Status}}"
```

---

## 3. Database Setup

### 3.1 Create the AutonomousBusiness Database

```bash
docker exec supabase-db psql -U postgres -c "CREATE DATABASE \"AutonomousBusiness\";"
```

### 3.2 Create the Youtube-Library Database

**This is required** even if you don't use it. A legacy n8n credential references this database, and without it, Postgres logs fill with `FATAL: database "Youtube-Library" does not exist` errors that flood connection pools.

```bash
docker exec supabase-db psql -U postgres -c "CREATE DATABASE \"Youtube-Library\";"
```

### 3.3 Run Drizzle Migrations

From the `web/` directory (after completing [Section 4](#4-nextjs-application)):

```bash
cd web
npm run db:migrate
```

This creates all 15 tables with embedded seed data:
- **Lookup tables:** `business_model_types` (8 rows), `submission_sources` (2 rows), `step_categories` (15 rows), `rate_limits` (2 rows)
- **Core tables:** `submissions`, `source_documents`, `idea_models`, `claimed_process_steps`, `claimed_metrics`, `tools_mentioned`, `assumptions`, `category_tags`
- **System tables:** `api_calls_log`, `audit_log`, `n8n_workflow_runs`

### 3.4 Verify Database

```bash
docker exec supabase-db psql -U postgres -d AutonomousBusiness -c "\dt"
```

Should list 15 tables. Verify seed data:

```bash
docker exec supabase-db psql -U postgres -d AutonomousBusiness -c "SELECT count(*) FROM business_model_types;"
# Expected: 8

docker exec supabase-db psql -U postgres -d AutonomousBusiness -c "SELECT count(*) FROM submission_sources;"
# Expected: 2

docker exec supabase-db psql -U postgres -d AutonomousBusiness -c "SELECT count(*) FROM step_categories;"
# Expected: 15
```

---

## 4. Next.js Application

### 4.1 Install Dependencies

```bash
cd C:\Projects\Autonomous-Business-Idea-Testing-Agent\web
npm install
```

### 4.2 Environment Configuration

Create `web/.env.local`:

```env
DATABASE_URL=postgresql://postgres.local-pooler:<SUPABASE_POSTGRES_PASSWORD>@localhost:6543/AutonomousBusiness
N8N_WEBHOOK_BASE_URL=http://localhost:5678
N8N_WEBHOOK_SECRET=<SHARED_SECRET>
```

> **Critical:** The username MUST be `postgres.local-pooler` (tenant-prefixed). Plain `postgres` fails with "Tenant or user not found." The password is the `POSTGRES_PASSWORD` from `C:\host-n8n-supabase\.env`.

### 4.3 Run Migrations and Start

```bash
npm run db:migrate
npm run dev
```

### 4.4 Verify

Open http://localhost:3000 — you should see the app. Navigate to `/submit` for the submission form, `/dashboard` for the pipeline dashboard.

### Key npm Scripts

| Script | Command | Purpose |
|--------|---------|---------|
| `dev` | `next dev` | Start dev server on port 3000 |
| `db:generate` | `drizzle-kit generate` | Generate migration from schema changes |
| `db:migrate` | `drizzle-kit migrate` | Apply pending migrations |
| `db:seed-dev` | `tsx src/lib/db/seed-dev.ts` | Seed sample data for UI testing |
| `db:reset` | `tsx src/lib/db/reset.ts` | Drop + recreate DB (dev only) |
| `test` | `vitest` | Run tests in watch mode |
| `test:run` | `vitest run` | Run tests once |

---

## 5. Host Scripts

These scripts run on the Windows host machine (called by n8n via SSH). Create them at `C:\scripts\`.

### 5.1 ytdlp-extract.sh

```bash
#!/bin/bash
set -e

# Accept URL from arg or EXTRACT_URL env var
URL="${1:-$EXTRACT_URL}"
if [ -z "$URL" ]; then
  echo "ERROR: No URL provided (pass as arg or set EXTRACT_URL env var)" >&2
  exit 1
fi

# Extract metadata
META=$(python -m yt_dlp --skip-download --print '%(id)s|||%(title)s|||%(channel)s|||%(upload_date)s|||%(duration)s' "$URL" 2>/dev/null)
VIDEO_ID=$(echo "$META" | cut -d'|' -f1)

# Use a consistent temp directory
TMPDIR="${TEMP:-/tmp}"

# Download subtitles
python -m yt_dlp --skip-download --write-auto-sub --sub-lang 'en' --sub-format srt -o "${TMPDIR}/ytdlp_${VIDEO_ID}.%(ext)s" "$URL" 2>/dev/null || true

# Output results
echo "META:$META"
echo '---TRANSCRIPT---'
cat "${TMPDIR}/ytdlp_${VIDEO_ID}.en.srt" 2>/dev/null || echo 'TRANSCRIPT_UNAVAILABLE'
```

**Save to:** `C:\scripts\ytdlp-extract.sh`

**Test locally:**
```bash
bash /c/scripts/ytdlp-extract.sh "https://www.youtube.com/watch?v=<VIDEO_ID>"
```

Expected output:
```
META:VIDEO_ID|||Video Title|||Channel Name|||20260101|||300
---TRANSCRIPT---
1
00:00:00,000 --> 00:00:03,000
Hello and welcome...
```

### 5.2 claude-extract.sh

```bash
#!/bin/bash
set -e

PROMPT_FILE="$1"
if [ -z "$PROMPT_FILE" ] || [ ! -f "$PROMPT_FILE" ]; then
  echo "ERROR: Prompt file not found: $PROMPT_FILE" >&2
  exit 1
fi

# Pipe prompt to claude CLI via stdin
cat "$PROMPT_FILE" | claude --output-format json

# Clean up
rm -f "$PROMPT_FILE" 2>/dev/null || true
```

**Save to:** `C:\scripts\claude-extract.sh`

**Test locally** (after writing a test prompt file):
```bash
echo "Return JSON: {\"test\": true}" > /tmp/test-prompt.txt
bash /c/scripts/claude-extract.sh /tmp/test-prompt.txt
```

---

## 6. n8n Workflow: Phase 01 — INGEST

### Workflow Overview

**ID:** `B2IuJap0ATyMOhyMFxelD`
**Name:** "Phase 01 — INGEST"
**16 nodes** — 12 on the happy path, 3 error handlers, 1 utility node

### Connection Flow

```
Webhook
  └─► Update to Processing (Postgres)
        └─► Log Processing Start (Postgres)
              └─► SSH — yt-dlp Extract
                    ├─► Parse yt-dlp Output (Code)
                    │     └─► Persist Source Document (Postgres)
                    │           └─► Log yt-dlp Cost (Postgres)
                    │                 └─► Build Extraction Prompt (Code)
                    │                       └─► Write Prompt File (Execute Command)
                    │                             └─► SSH — Claude CLI
                    │                                   ├─► Parse Claude Output (Code)
                    │                                   │     └─► HTTP — Callback to Next.js
                    │                                   │           └─► Log n8n Run Success (Postgres)
                    │                                   └─► On Error — Update Failed (Postgres)
                    └─► On Error — Update Failed (Postgres)
                          └─► On Error — Log Audit (Postgres)
                                └─► On Error — Log n8n Run (Postgres)
```

### Node-by-Node Specification

---

#### Node 1: Webhook

| Property | Value |
|----------|-------|
| **Type** | `n8n-nodes-base.webhook` |
| **Path** | `ingest` |
| **Method** | POST |
| **Full URL** | `http://localhost:5678/webhook/ingest` |

**Expected body:**
```json
{
  "submission_id": "uuid",
  "url": "https://youtube.com/watch?v=...",
  "source": "human",
  "annotations": "optional text"
}
```

---

#### Node 2: Update to Processing

| Property | Value |
|----------|-------|
| **Type** | `n8n-nodes-base.postgres` |
| **Operation** | Execute Query |
| **Credential** | Postgres account (`J8ZgGXOHrYxKxkgc`) |

**Query:**
```sql
UPDATE submissions
SET status = 'processing',
    processing_started_at = NOW(),
    processing_worker_id = 'n8n'
WHERE id = '{{ $json.body.submission_id }}'
RETURNING id, url, source, annotations, status, processing_started_at
```

---

#### Node 3: Log Processing Start

| Property | Value |
|----------|-------|
| **Type** | `n8n-nodes-base.postgres` |
| **Operation** | Execute Query |
| **Credential** | Postgres account |

**Query:**
```sql
INSERT INTO audit_log (event_type, entity_type, entity_id, stage, actor, old_value, new_value)
VALUES (
  'status_change',
  'submission',
  '{{ $('Update to Processing').first().json.id }}',
  'ingest',
  'n8n',
  '{"status": "queued"}'::jsonb,
  '{"status": "processing"}'::jsonb
)
```

---

#### Node 4: SSH — yt-dlp Extract

| Property | Value |
|----------|-------|
| **Type** | `n8n-nodes-base.ssh` |
| **Credential** | SSH Password account (`9mMCPfH4EiQ4Ky5l`) |

**Command (n8n expression):**
```
={{ "& 'C:\\PROGRA~1\\Git\\bin\\bash.exe' '/c/scripts/ytdlp-extract.sh' '" + $('Update to Processing').first().json.url + "'" }}
```

> **Why this format?** See [Gotcha #2](#gotcha-2-ssh-commands-fail-with--not-valid) and [Gotcha #3](#gotcha-3-working-ssh-command-format).

---

#### Node 5: Parse yt-dlp Output

| Property | Value |
|----------|-------|
| **Type** | `n8n-nodes-base.code` |
| **Version** | 2 |

**JavaScript:**
```javascript
const stdout = $input.first().json.stdout || '';
const webhookBody = $('Webhook').first().json.body;

// Parse metadata line
const metaMatch = stdout.match(/META:([^\n]+)/);
if (!metaMatch) throw new Error('yt-dlp metadata not found. stdout: ' + stdout.slice(0, 300));

const parts = metaMatch[1].split('|||');
const videoId = (parts[0] || '').trim();
const title = (parts[1] || '').trim();
const channelName = (parts[2] || '').trim();
const uploadDate = (parts[3] || '').trim();
const duration = parseInt(parts[4] || '0') || 0;

// Extract transcript (everything after separator)
const sepIdx = stdout.indexOf('---TRANSCRIPT---\n');
let transcript = null;
let transcriptAvailable = false;

if (sepIdx >= 0) {
  const raw = stdout.slice(sepIdx + '---TRANSCRIPT---\n'.length).trim();
  if (raw && raw !== 'TRANSCRIPT_UNAVAILABLE') {
    transcript = raw;
    transcriptAvailable = true;
  }
}

return [{
  json: {
    videoId,
    title,
    channelName,
    uploadDate,
    duration,
    transcript,
    transcriptAvailable,
    submissionId: webhookBody.submission_id,
    submissionUrl: webhookBody.url,
    submissionSource: webhookBody.source,
    annotations: webhookBody.annotations || null
  }
}];
```

---

#### Node 6: Persist Source Document

| Property | Value |
|----------|-------|
| **Type** | `n8n-nodes-base.postgres` |
| **Operation** | Execute Query |
| **Credential** | Postgres account |

**Query:**
```sql
INSERT INTO source_documents (
  submission_id, video_id, title, channel_name,
  source_type, raw_content, content_format, metadata
)
VALUES (
  '{{ $json.submissionId }}',
  '{{ $json.videoId }}',
  '{{ $json.title }}',
  '{{ $json.channelName }}',
  'youtube_video',
  '{{ $json.transcript?.replace(/'/g, "''") ?? "" }}',
  'srt',
  '{"upload_date": "{{ $json.uploadDate }}", "duration_seconds": {{ $json.duration }}, "transcript_available": {{ $json.transcriptAvailable }}}'::jsonb
)
RETURNING id
```

---

#### Node 7: Log yt-dlp Cost

| Property | Value |
|----------|-------|
| **Type** | `n8n-nodes-base.postgres` |
| **Operation** | Execute Query |
| **Credential** | Postgres account |

**Query:**
```sql
INSERT INTO api_calls_log (submission_id, stage, service_name, operation, estimated_cost_usd, success)
VALUES (
  '{{ $('Parse yt-dlp Output').first().json.submissionId }}',
  'ingest', 'yt-dlp', 'transcript_extraction', 0, true
)
```

---

#### Node 8: Build Extraction Prompt

| Property | Value |
|----------|-------|
| **Type** | `n8n-nodes-base.code` |
| **Version** | 2 |

**JavaScript:**
```javascript
const ytdlp = $('Parse yt-dlp Output').first().json;
const webhook = $('Webhook').first().json.body;

// Format upload date as YYYY-MM-DD
let publishedDate = 'Unknown';
if (ytdlp.uploadDate && ytdlp.uploadDate.length === 8) {
  publishedDate = `${ytdlp.uploadDate.slice(0,4)}-${ytdlp.uploadDate.slice(4,6)}-${ytdlp.uploadDate.slice(6,8)}`;
}

const PROMPT_TEMPLATE = `You are a **Business Idea Extraction Analyst** — a specialist who reads source material (video transcripts, blog posts, Reddit threads) and produces structured, skeptical, citation-grounded business idea models. You do not evaluate whether ideas are good or bad. You extract what the source *claims*, tag your confidence in each extraction, and flag every assumption the creator makes without proving.

Your output will be consumed by downstream automated agents. Precision in structure and honesty in confidence scores matters more than completeness. A missing field marked null is better than a hallucinated field marked 0.9.

This extraction feeds a pipeline where errors compound across 7 subsequent stages. Every unsupported claim you let through untagged, every fabricated citation, every inflated confidence score degrades every decision made downstream. Be rigorous.

---

Annotations (if provided): {{annotations}}

---

Source Context:
- URL: {{source_url}}
- Creator: {{source_creator}}
- Published date: {{source_published_date}}
- Source type: {{source_type}}

For youtube_video sources, citation timestamps use MM:SS format.

---

Extract a complete Idea Model following these phases:

Phase 2: Classify business model as one of: service | ecommerce | content_creator | marketplace | saas | community | devtool | other. Multiple distinct ideas = multiple elements in idea_models array. Non-business content = UNPROCESSABLE (return empty array).

Phase 3: Write summary (max 500 chars) answering what the creator proposes, for whom, and how it makes money.

Phase 4: Extract every claimed process step with: step_number, description, category (infrastructure/tooling/market_research/audience_building/content_creation/lead_generation/outreach/conversion/pricing/fulfillment/distribution/retention/analytics/operations/other), citation_timestamp_start/end (MM:SS or null), citation_quote (max 300 chars), confidence (0-1). Every step MUST have a direct citation.

Phase 5: Extract every claimed metric with: metric_name, value (as string), citation, verified (always false).

Phase 6: List tools_mentioned as array of name strings only.

Phase 7: Flag assumptions with: statement, risk_level (high/medium/low), your_context.

Phase 8: Generate 3-7 category_tags and classify time_sensitivity (evergreen/trending/time_boxed/unknown). Include market_window_deadline date string if time_boxed, else null.

---

Return ONLY valid JSON. No markdown fences. No commentary outside JSON.

{"idea_models": [{"business_model_type": "", "classification_confidence": 0.0, "summary": "", "claimed_process": [{"step_number": 1, "description": "", "category": "", "citation_timestamp_start": null, "citation_timestamp_end": null, "citation_quote": "", "confidence": 0.0}], "claimed_metrics": [{"metric_name": "", "value": "", "citation": "", "verified": false}], "tools_mentioned": [], "assumptions": [{"statement": "", "risk_level": "", "your_context": ""}], "category_tags": [], "time_sensitivity": "", "market_window_deadline": null}]}

---

Source Transcript:

{{transcript}}`;

const transcript = ytdlp.transcript || '(No transcript available — video may lack captions)';

const prompt = PROMPT_TEMPLATE
  .replace('{{annotations}}', webhook.annotations || 'None provided')
  .replace('{{source_url}}', webhook.url)
  .replace('{{source_creator}}', ytdlp.channelName || 'Unknown')
  .replace('{{source_published_date}}', publishedDate)
  .replace('{{source_type}}', 'youtube_video')
  .replace('{{transcript}}', transcript);

// Escape single quotes for shell safety
const escapedPrompt = prompt.replace(/'/g, "'\"'\"'");

const base64Prompt = Buffer.from(prompt).toString('base64');
return [{ json: { prompt, escapedPrompt, base64Prompt, submissionId: webhook.submission_id } }];
```

> **Key insight:** The prompt is base64-encoded here because it gets written to the shared volume in the next node. This avoids the 32K command-line length limit.

---

#### Node 9: Write Prompt File

| Property | Value |
|----------|-------|
| **Type** | `n8n-nodes-base.executeCommand` |

**Command (n8n expression):**
```
={{ "echo '" + $json.base64Prompt + "' | base64 -d > /data/shared/prompt_" + $json.submissionId + ".txt" }}
```

> **Why Execute Command instead of SSH?** This runs inside the n8n container where `/data/shared` is mounted. The file appears on the host at `C:\host-n8n-supabase\shared\prompt_<id>.txt`. The SSH node then reads this file from the host side. See [Gotcha #6](#gotcha-6-large-prompts-fail-with-unable-to-exec).

> **Why is base64 safe in single quotes?** Base64 output only contains `A-Za-z0-9+/=` — no characters that need shell escaping.

---

#### Node 10: SSH — Claude CLI

| Property | Value |
|----------|-------|
| **Type** | `n8n-nodes-base.ssh` |
| **Credential** | SSH Password account (`9mMCPfH4EiQ4Ky5l`) |

**Command (n8n expression):**
```
={{ "& 'C:\\PROGRA~1\\Git\\bin\\bash.exe' '/c/scripts/claude-extract.sh' '/c/host-n8n-supabase/shared/prompt_" + $('Build Extraction Prompt').first().json.submissionId + ".txt'" }}
```

> The claude-extract.sh script reads the prompt file, pipes it to `claude --output-format json`, then cleans up the file. Typical execution time: 30–120 seconds depending on transcript length.

---

#### Node 11: Parse Claude Output

| Property | Value |
|----------|-------|
| **Type** | `n8n-nodes-base.code` |
| **Version** | 2 |

**JavaScript:**
```javascript
const stdout = ($input.first().json.stdout || '').trim();
const startTime = new Date($('Update to Processing').first().json.processing_started_at || Date.now()).getTime();
const extractionDurationMs = Date.now() - startTime;

let ideaModels;
try {
  // Claude CLI --output-format json returns { "type": "result", "result": "<text>" }
  const outer = JSON.parse(stdout);
  const resultText = (typeof outer.result === 'string') ? outer.result : stdout;

  // Try direct parse first
  try {
    const parsed = JSON.parse(resultText);
    ideaModels = parsed.idea_models || [];
  } catch {
    // Fall back: strip markdown fences if LLM ignored instructions
    const fenceMatch = resultText.match(/```(?:json)?\n?([\s\S]+?)\n?```/);
    if (fenceMatch) {
      const parsed = JSON.parse(fenceMatch[1]);
      ideaModels = parsed.idea_models || [];
    } else {
      throw new Error('Could not parse inner JSON from Claude result');
    }
  }
} catch (e) {
  throw new Error(`Claude output parse failed: ${e.message}. stdout (first 500): ${stdout.slice(0, 500)}`);
}

const ytdlp = $('Parse yt-dlp Output').first().json;
const webhook = $('Webhook').first().json.body;
const sourceDocId = $('Persist Source Document').first().json.id;

return [{
  json: {
    submissionId: webhook.submission_id,
    videoId: ytdlp.videoId,
    sourceDocumentId: sourceDocId,
    ideaModels,
    extractionDurationMs
  }
}];
```

---

#### Node 12: HTTP — Callback to Next.js

| Property | Value |
|----------|-------|
| **Type** | `n8n-nodes-base.httpRequest` |
| **Method** | POST |
| **Timeout** | 30000ms |

**URL (n8n expression):**
```
=http://host.docker.internal:3000/api/submissions/{{ $json.submissionId }}/callback
```

> **Why `host.docker.internal`?** From inside the n8n Docker container, `localhost` refers to the container itself. `host.docker.internal` resolves to the host machine where Next.js runs.

**Body (n8n expression):**
```
={{ JSON.stringify({ submission_id: $json.submissionId, video_id: $json.videoId, source_document_id: $json.sourceDocumentId, extraction_result: { idea_models: $json.ideaModels }, metadata: { extraction_duration_ms: $json.extractionDurationMs } }) }}
```

**Headers:**
```
Content-Type: application/json
```

---

#### Node 13: Log n8n Run Success

| Property | Value |
|----------|-------|
| **Type** | `n8n-nodes-base.postgres` |
| **Operation** | Execute Query |
| **Credential** | Postgres account |

**Query:**
```sql
INSERT INTO n8n_workflow_runs (
  submission_id, stage, n8n_workflow_id, n8n_workflow_name,
  n8n_execution_id, status, completed_at
)
VALUES (
  '{{ $('Parse Claude Output').first().json.submissionId }}',
  'ingest',
  '{{ $workflow.id }}',
  '{{ $workflow.name }}',
  '{{ $execution.id }}',
  'success',
  NOW()
)
```

---

#### Node 14: On Error — Update Failed

| Property | Value |
|----------|-------|
| **Type** | `n8n-nodes-base.postgres` |
| **Position** | Below main flow (error branch) |

**Query:**
```sql
UPDATE submissions
SET status = 'failed',
    status_reason = '{{ $json.error?.message?.slice(0, 500)?.replace(/'/g, "''") ?? "Unknown error" }}',
    processing_completed_at = NOW()
WHERE id = '{{ $('Webhook').first().json.body.submission_id }}'
```

---

#### Node 15: On Error — Log Audit

| Property | Value |
|----------|-------|
| **Type** | `n8n-nodes-base.postgres` |

**Query:**
```sql
INSERT INTO audit_log (
  event_type, entity_type, entity_id, stage, actor,
  old_value, new_value, metadata
)
VALUES (
  'status_change',
  'submission',
  '{{ $('Webhook').first().json.body.submission_id }}',
  'ingest',
  'n8n',
  '{"status": "processing"}'::jsonb,
  '{"status": "failed"}'::jsonb,
  jsonb_build_object('error', '{{ $json.error?.message?.slice(0, 500)?.replace(/'/g, "''") ?? "Unknown" }}')
)
```

---

#### Node 16: On Error — Log n8n Run

| Property | Value |
|----------|-------|
| **Type** | `n8n-nodes-base.postgres` |

**Query:**
```sql
INSERT INTO n8n_workflow_runs (
  submission_id, stage, n8n_workflow_id, n8n_workflow_name,
  n8n_execution_id, status, completed_at, error_message
)
VALUES (
  '{{ $('Webhook').first().json.body.submission_id }}',
  'ingest',
  '{{ $workflow.id }}',
  '{{ $workflow.name }}',
  '{{ $execution.id }}',
  'error',
  NOW(),
  '{{ $json.error?.message?.slice(0, 500)?.replace(/'/g, "''") ?? "Unknown" }}'
)
```

---

## 7. n8n Workflow: Stuck Job Recovery

**Name:** "INGEST — Stuck Job Recovery"
**ID:** `vFD1KJUvxG9SA3uJPGj8l`

### Nodes

#### Schedule — Every 5 Minutes
- **Type:** `n8n-nodes-base.scheduleTrigger`
- **Rule:** `{ interval: [{ field: 'minutes' }] }` (runs every minute by default; label says 5 minutes)

#### Fail MAX_RETRIES Submissions
```sql
UPDATE submissions
SET status = 'failed',
    status_reason = 'MAX_RETRIES_EXCEEDED',
    processing_completed_at = NOW()
WHERE status = 'processing'
  AND processing_started_at < NOW() - INTERVAL '15 minutes'
  AND retry_count >= 3
RETURNING id, retry_count
```

#### Reset Stuck to Queued
```sql
UPDATE submissions
SET status = 'queued',
    processing_started_at = NULL,
    processing_worker_id = NULL,
    retry_count = retry_count + 1
WHERE status = 'processing'
  AND processing_started_at < NOW() - INTERVAL '15 minutes'
  AND retry_count < 3
RETURNING id, retry_count
```

#### Log MAX_RETRIES Events
```sql
INSERT INTO audit_log (event_type, entity_type, entity_id, stage, actor, old_value, new_value, metadata)
SELECT 'max_retries_exceeded', 'submission', id::text::uuid, 'ingest', 'cron',
  '{"status": "processing"}'::jsonb,
  '{"status": "failed"}'::jsonb,
  jsonb_build_object('retry_count', retry_count, 'reason', 'MAX_RETRIES_EXCEEDED')
FROM submissions
WHERE status = 'failed'
  AND status_reason = 'MAX_RETRIES_EXCEEDED'
  AND processing_completed_at > NOW() - INTERVAL '1 minute'
```

#### Log Recovery Events
```sql
INSERT INTO audit_log (event_type, entity_type, entity_id, stage, actor, old_value, new_value, metadata)
SELECT 'stuck_job_recovered', 'submission', id::text::uuid, 'ingest', 'cron',
  '{"status": "processing"}'::jsonb,
  jsonb_build_object('status', 'queued', 'retry_count', retry_count),
  jsonb_build_object('retry_count', retry_count)
FROM submissions
WHERE status = 'queued'
  AND retry_count > 0
  AND submitted_at < NOW() - INTERVAL '5 minutes'
```

---

## 8. n8n Credentials

### SSH Password Account

| Field | Value |
|-------|-------|
| **Credential ID** | `9mMCPfH4EiQ4Ky5l` |
| **Host** | `host.docker.internal` |
| **Port** | 22 |
| **Username** | `<WINDOWS_USERNAME>` |
| **Password** | `<WINDOWS_PASSWORD>` |
| **Authentication** | Password |

> The Windows user must have SSH server enabled. The `host.docker.internal` hostname resolves from inside Docker containers to the host machine.

### Postgres Account (AutonomousBusiness)

| Field | Value |
|-------|-------|
| **Credential ID** | `J8ZgGXOHrYxKxkgc` |
| **Host** | `db` |
| **Database** | `AutonomousBusiness` |
| **User** | `postgres` |
| **Password** | `<SUPABASE_POSTGRES_PASSWORD>` |
| **Port** | `5432` |
| **SSL** | Disable |

> **Critical:** The host is `db` — this is the Docker network hostname for `supabase-db`. NOT `localhost`, NOT `host.docker.internal`. The n8n container is on the `supabase-network` where `supabase-db` is accessible as `db`.

> **Critical:** You MUST include the `user`, `port`, and `ssl` fields even though they seem like defaults. n8n's Postgres credential requires all fields explicitly.

### Verifying Credentials

1. Open n8n at http://localhost:5678
2. Go to Settings → Credentials
3. Click each credential and use "Test" to verify connectivity

---

## 9. Critical Gotchas & Solutions

### Gotcha 1: n8n workflow changes not taking effect

**Symptom:** You update workflow nodes via the database or API, but the webhook still executes the old version.

**Root cause:** n8n stores active workflow versions in the `workflow_history` table. The `workflow_entity.activeVersionId` points to a `workflow_history.versionId`. Webhook triggers execute the **active version**, NOT the `workflow_entity.nodes` directly.

**Fix:** Update BOTH tables:
```bash
# 1. Update workflow_entity
docker cp nodes.json n8n_supabase_4e5f11ea_n8n-postgres-1://tmp/nodes.json
docker exec n8n_supabase_4e5f11ea_n8n-postgres-1 psql -U postgres -c "
  UPDATE workflow_entity
  SET nodes = pg_read_file('//tmp/nodes.json')::jsonb
  WHERE id = 'B2IuJap0ATyMOhyMFxelD';
"

# 2. Update the active version in workflow_history
docker exec n8n_supabase_4e5f11ea_n8n-postgres-1 psql -U postgres -c "
  UPDATE workflow_history
  SET nodes = (SELECT nodes FROM workflow_entity WHERE id = 'B2IuJap0ATyMOhyMFxelD')
  WHERE \"workflowId\" = 'B2IuJap0ATyMOhyMFxelD'
    AND \"versionId\" = (SELECT \"activeVersionId\" FROM workflow_entity WHERE id = 'B2IuJap0ATyMOhyMFxelD');
"
```

---

### Gotcha 2: SSH commands fail with `||` not valid

**Symptom:** SSH Execute Command fails with errors like `The term '||' is not recognized` or `Unexpected token '|'`.

**Root cause:** Windows SSH defaults to PowerShell (`C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe`), not bash. PowerShell syntax differs from bash. Additionally, n8n prefixes all SSH commands with `cd / ; `.

**Fix:** Do NOT write bash commands directly. Instead, invoke Git Bash explicitly. See [Gotcha #3](#gotcha-3-working-ssh-command-format).

---

### Gotcha 3: Working SSH command format

**Symptom:** Need to run bash scripts via SSH from n8n on Windows.

**Root cause:** Must explicitly invoke Git Bash from within PowerShell.

**Fix:** Use PowerShell's `&` (call operator) with the Git Bash path:
```
& 'C:\PROGRA~1\Git\bin\bash.exe' '/c/scripts/script.sh' 'arg1'
```

As an n8n expression (with double backslashes for JS evaluation):
```
={{ "& 'C:\\PROGRA~1\\Git\\bin\\bash.exe' '/c/scripts/ytdlp-extract.sh' '" + $json.url + "'" }}
```

> **Why `PROGRA~1`?** This is the 8.3 short name for `Program Files`. It avoids spaces in paths that cause quoting issues.

---

### Gotcha 4: n8n expressions not evaluated in SSH node

**Symptom:** The SSH node sends the literal text `{{ $json.url }}` instead of the actual URL value.

**Root cause:** Inline `{{ }}` expressions without the `=` prefix are NOT evaluated in the SSH node's command field.

**Fix:** Prefix the entire command with `=`:
```
={{ "& 'C:\\PROGRA~1..." + $json.someValue + "..." }}
```

The `=` tells n8n to evaluate the entire string as a JavaScript expression.

---

### Gotcha 5: Backslashes disappear in paths

**Symptom:** Path `C:\PROGRA~1\Git` becomes `C:PROGRA~1Git` or similar.

**Root cause:** In n8n expressions prefixed with `=`, the value is evaluated as JavaScript. JavaScript treats `\` as an escape character, so `\P` becomes just `P`.

**Fix:** Double-escape backslashes: `C:\\\\PROGRA~1\\\\Git` in the expression source. Alternatively, use the string concatenation approach shown in [Gotcha #3](#gotcha-3-working-ssh-command-format) — `"& 'C:\\PROGRA~1\\Git..."` uses only two backslashes because the outer string uses double quotes where `\\` produces a single `\`.

---

### Gotcha 6: Large prompts fail with "Unable to exec"

**Symptom:** The SSH Claude CLI command fails with "Unable to exec" or is truncated.

**Root cause:** PowerShell wraps SSH commands in `powershell.exe -Command "..."` which has a ~32K character limit (Windows CreateProcess limit). Extraction prompts with full transcripts easily exceed this.

**Fix:** Write the prompt to a shared volume file, then pass the file path to the script:

1. **Build Extraction Prompt** (Code node) → base64-encodes the prompt
2. **Write Prompt File** (Execute Command node) → `echo '<base64>' | base64 -d > /data/shared/prompt_<id>.txt` — runs inside the n8n container
3. **SSH — Claude CLI** → calls `claude-extract.sh` with the file path (from the host side: `/c/host-n8n-supabase/shared/prompt_<id>.txt`)

---

### Gotcha 7: Code node `require('fs')` blocked

**Symptom:** `Error: Module 'fs' is disallowed` in n8n Code node.

**Root cause:** n8n's Code node sandbox blocks `require()` for security. `require('fs')`, `require('path')`, etc. all fail.

**Fix:** Use the Execute Command node for filesystem operations instead. `Buffer` IS available in Code nodes (for base64 encoding). `$('NodeName')` references work. `$json` and `$input` work normally.

---

### Gotcha 8: "Connection terminated unexpectedly" on Postgres

**Symptom:** Random Postgres queries fail with "Connection terminated unexpectedly" or queries run against the wrong database.

**Root cause:** n8n may cross-contaminate connection pools between credentials. If one credential points to a non-existent database, the error spills over to other credentials' connections.

**Fix:**
1. Ensure ALL Postgres credentials point to valid, existing databases
2. Create the `Youtube-Library` database (see [Section 3.2](#32-create-the-youtube-library-database)) to eliminate FATAL errors
3. Diagnose with: `docker exec supabase-db psql -U postgres -c "SELECT datname, state, query FROM pg_stat_activity WHERE application_name LIKE 'n8n%';"`

---

### Gotcha 9: `/tmp` in docker exec becomes Windows path

**Symptom:** `docker exec` commands that reference `/tmp` get the path converted to `C:/Users/.../AppData/Local/Temp`.

**Root cause:** Git Bash (MSYS) automatically converts Unix-style paths to Windows paths. `/tmp` triggers this conversion.

**Fix:** Use double-slash `//tmp` to suppress MSYS path conversion:
```bash
docker exec container psql -c "SELECT pg_read_file('//tmp/file.json')"
```

Or use explicit Windows paths for `docker cp`:
```bash
docker cp "C:/path/to/file" container:/tmp/file
```

---

### Gotcha 10: n8n Postgres credential missing fields

**Symptom:** Postgres credential fails to connect or behaves unexpectedly.

**Root cause:** n8n's Postgres credential requires explicit values for `user`, `port`, and `ssl` even when they seem like defaults.

**Fix:** Always set all fields:
- **Host:** `db`
- **Database:** `AutonomousBusiness`
- **User:** `postgres`
- **Port:** `5432`
- **SSL:** `Disable`
- **Password:** (from `.env`)

---

### Gotcha 11: Youtube-Library database flood

**Symptom:** Postgres logs filled with `FATAL: database "Youtube-Library" does not exist` appearing many times per second.

**Root cause:** A legacy n8n credential references the `Youtube-Library` database. Even though the credential isn't actively used, n8n's connection pool still attempts to connect, generating continuous FATAL errors that overwhelm the connection pool and destabilize other connections.

**Fix:** Create the database:
```bash
docker exec supabase-db psql -U postgres -c "CREATE DATABASE \"Youtube-Library\";"
```

---

## 10. End-to-End Verification

### Prerequisites
- All Docker containers running (`docker ps` shows healthy status)
- Next.js dev server running (`npm run dev` in `web/`)
- n8n accessible at http://localhost:5678
- Both workflows activated in n8n

### Test Procedure

**Step 1: Submit a YouTube URL**

Navigate to http://localhost:3000/submit and enter a YouTube URL with business content (e.g., a "how to start a business" video).

**Step 2: Verify queued status**

Navigate to http://localhost:3000/dashboard. The submission should appear with status `queued`.

**Step 3: Verify n8n execution**

Open http://localhost:5678 and check the "Phase 01 — INGEST" workflow executions. A new execution should be running.

**Step 4: Wait for completion**

The pipeline takes approximately 2-3 minutes:
- yt-dlp transcript extraction: ~10-30 seconds
- Claude CLI extraction: ~30-120 seconds
- Callback + persistence: ~1-2 seconds

**Step 5: Verify ingested status**

Refresh the dashboard. The submission should show status `ingested` with an idea count.

**Step 6: View extracted data**

Click the submission to navigate to `/submissions/[id]`. You should see:
- Submission metadata (URL, source, timestamps)
- Extracted business idea(s) with:
  - Business model type and confidence score
  - Summary
  - Claimed process steps with citations
  - Claimed metrics
  - Tools mentioned
  - Assumptions with risk levels
  - Category tags and time sensitivity

**Step 7: Database verification**

```bash
# Check submission status
docker exec supabase-db psql -U postgres -d AutonomousBusiness -c \
  "SELECT id, url, status, processing_started_at, processing_completed_at FROM submissions ORDER BY submitted_at DESC LIMIT 5;"

# Check extracted ideas
docker exec supabase-db psql -U postgres -d AutonomousBusiness -c \
  "SELECT id, submission_id, business_model_type, classification_confidence, idea_number FROM idea_models ORDER BY ingested_at DESC LIMIT 5;"

# Check audit trail
docker exec supabase-db psql -U postgres -d AutonomousBusiness -c \
  "SELECT event_type, entity_id, old_value, new_value, created_at FROM audit_log ORDER BY created_at DESC LIMIT 10;"

# Check n8n execution log
docker exec supabase-db psql -U postgres -d AutonomousBusiness -c \
  "SELECT submission_id, status, n8n_execution_id, completed_at FROM n8n_workflow_runs ORDER BY completed_at DESC LIMIT 5;"

# Check API cost log
docker exec supabase-db psql -U postgres -d AutonomousBusiness -c \
  "SELECT submission_id, service_name, operation, estimated_cost_usd FROM api_calls_log ORDER BY created_at DESC LIMIT 5;"
```

---

## 11. Troubleshooting

### Check n8n Execution Logs

1. Open http://localhost:5678
2. Click on the "Phase 01 — INGEST" workflow
3. Click "Executions" tab
4. Click on the failed execution
5. Each node shows its input/output data — click the failed node to see the error

### Inspect Execution Data via Database

```bash
# List recent executions
docker exec n8n_supabase_4e5f11ea_n8n-postgres-1 psql -U postgres -c \
  "SELECT id, \"workflowId\", status, \"startedAt\", \"stoppedAt\"
   FROM execution_entity
   ORDER BY \"startedAt\" DESC LIMIT 10;"

# Get execution data (large — pipe to file)
docker exec n8n_supabase_4e5f11ea_n8n-postgres-1 psql -U postgres -c \
  "SELECT data::text
   FROM execution_entity
   WHERE id = '<EXECUTION_ID>';" > /tmp/exec_data.json
```

### Reset a Stuck Submission

```bash
docker exec supabase-db psql -U postgres -d AutonomousBusiness -c \
  "UPDATE submissions
   SET status = 'queued',
       processing_started_at = NULL,
       processing_worker_id = NULL
   WHERE id = '<SUBMISSION_ID>';"
```

Then manually trigger via the Next.js reprocess button at `/submissions/<id>`, or call the webhook directly:

```bash
curl -X POST http://localhost:5678/webhook/ingest \
  -H "Content-Type: application/json" \
  -d '{"submission_id": "<SUBMISSION_ID>", "url": "<URL>", "source": "human"}'
```

### Update n8n Workflow Nodes via Database

When you need to change node configurations without the UI:

```bash
# 1. Export current nodes to file
docker exec n8n_supabase_4e5f11ea_n8n-postgres-1 psql -U postgres -t -c \
  "SELECT nodes FROM workflow_entity WHERE id = 'B2IuJap0ATyMOhyMFxelD';" > nodes.json

# 2. Edit nodes.json

# 3. Copy back and update
docker cp nodes.json n8n_supabase_4e5f11ea_n8n-postgres-1://tmp/nodes.json
docker exec n8n_supabase_4e5f11ea_n8n-postgres-1 psql -U postgres -c "
  UPDATE workflow_entity
  SET nodes = pg_read_file('//tmp/nodes.json')::jsonb
  WHERE id = 'B2IuJap0ATyMOhyMFxelD';
"

# 4. CRITICAL: Also update the active version (see Gotcha #1)
docker exec n8n_supabase_4e5f11ea_n8n-postgres-1 psql -U postgres -c "
  UPDATE workflow_history
  SET nodes = (SELECT nodes FROM workflow_entity WHERE id = 'B2IuJap0ATyMOhyMFxelD')
  WHERE \"workflowId\" = 'B2IuJap0ATyMOhyMFxelD'
    AND \"versionId\" = (
      SELECT \"activeVersionId\"
      FROM workflow_entity
      WHERE id = 'B2IuJap0ATyMOhyMFxelD'
    );
"
```

### Decrypt/Re-encrypt n8n Credentials

n8n encrypts credentials with `N8N_ENCRYPTION_KEY` from the `.env` file.

```javascript
// Run inside the n8n container or with CryptoJS available
const CryptoJS = require('crypto-js');
const key = '<N8N_ENCRYPTION_KEY>';  // from C:\host-n8n-supabase\.env

// Decrypt
const encrypted = '<encrypted_value_from_db>';
const decrypted = CryptoJS.AES.decrypt(encrypted, key).toString(CryptoJS.enc.Utf8);
console.log(JSON.parse(decrypted));

// Encrypt
const newData = { host: 'host.docker.internal', port: 22, username: 'user', password: 'pass' };
const newEncrypted = CryptoJS.AES.encrypt(JSON.stringify(newData), key).toString();
```

CryptoJS path inside the n8n container:
```
/usr/local/lib/node_modules/n8n/node_modules/.pnpm/crypto-js@4.2.0/node_modules/crypto-js
```

### Common Error Messages

| Error | Likely Cause | Fix |
|-------|-------------|-----|
| `yt-dlp metadata not found` | yt-dlp failed to extract | Check video URL is valid and accessible. Check deno is installed. |
| `TRANSCRIPT_UNAVAILABLE` | No captions on video | Video has no subtitles. Future: Supadata/Whisper fallback. |
| `Claude output parse failed` | Claude returned invalid JSON | Check the prompt file was written correctly. Check Claude CLI works locally. |
| `Connection terminated unexpectedly` | Postgres pool contamination | See [Gotcha #8](#gotcha-8-connection-terminated-unexpectedly-on-postgres). |
| `Tenant or user not found` | Wrong Postgres username | Use `postgres.local-pooler` for pooler connections (port 5432/6543). Use `postgres` for direct container access. |
| `Unable to exec` | SSH command too long | See [Gotcha #6](#gotcha-6-large-prompts-fail-with-unable-to-exec). |
| `Module 'fs' is disallowed` | Code node sandbox | See [Gotcha #7](#gotcha-7-code-node-requirefs-blocked). |
