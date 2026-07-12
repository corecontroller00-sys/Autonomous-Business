# Autonomous Business Idea Testing Agent — Comprehensive User Guide

> **Version:** 2.0 (March 2026)
> **Last updated:** 2026-03-06

## What This Tool Does

The Autonomous Business Idea Testing Agent takes a YouTube video URL containing a business idea and runs it through an automated pipeline that extracts, analyzes, researches, plans, builds, tests, monitors, diagnoses, and iterates on the idea — autonomously, with human approval gates at critical decision points.

You submit a URL. The system does the rest, pausing only when it needs your judgment.

---

## Table of Contents

1. [Quick Start](#1-quick-start)
2. [System Architecture](#2-system-architecture)
3. [The Pipeline — Phase by Phase](#3-the-pipeline--phase-by-phase)
4. [Projects, Revisions, and Iterations](#4-projects-revisions-and-iterations)
5. [Pages and Navigation](#5-pages-and-navigation)
6. [Submitting an Idea](#6-submitting-an-idea)
7. [The Dashboard](#7-the-dashboard)
8. [Submission Detail View](#8-submission-detail-view)
9. [Approval Gates](#9-approval-gates)
10. [Budget Management](#10-budget-management)
11. [Tool Registry and Automation Assessment](#11-tool-registry-and-automation-assessment)
12. [Pipeline Status Reference](#12-pipeline-status-reference)
13. [Auto-Advance Chain](#13-auto-advance-chain)
14. [Safety Circuit Breakers](#14-safety-circuit-breakers)
15. [Manual Intervention](#15-manual-intervention)
16. [External Service Integrations](#16-external-service-integrations)
17. [Environment Configuration](#17-environment-configuration)
18. [API Reference](#18-api-reference)
19. [Troubleshooting](#19-troubleshooting)
20. [Glossary](#20-glossary)

---

## 1. Quick Start

### Prerequisites

- Docker running with the `supabase-db` container (PostgreSQL)
- n8n instance running (default: `http://localhost:5678`)
- Node.js 18+ installed

### Start the Application

```bash
cd web
npm install
npm run dev
```

Open `http://localhost:3000` in your browser.

### First Submission

1. Click **Submit Idea** in the navigation bar.
2. Paste a YouTube URL containing a business idea.
3. Click **Submit Idea**.
4. Watch pipeline progress on the **Dashboard**.
5. Respond to approval gates on the **Approvals** page when the system needs your decision.

The system runs autonomously between approval gates. Each phase auto-advances to the next when it completes successfully.

---

## 2. System Architecture

### Technology Stack

| Component | Technology |
|-----------|-----------|
| Web App | Next.js (App Router, TypeScript, Tailwind CSS, shadcn/ui) |
| Database | PostgreSQL via Supabase Docker |
| ORM | Drizzle ORM |
| Workflow Engine | n8n (webhook-triggered workflows) |
| AI Model | Claude (via Claude CLI on host machine) |
| Transcript Extraction | yt-dlp (on host machine) |
| Tests | Vitest |

### How It Works

```
User → Next.js App → n8n Webhooks → Claude CLI + yt-dlp → Callback APIs → Database
                 ↑                                                    |
                 └────────────────────────────────────────────────────┘
```

1. The Next.js app receives submissions and manages state.
2. Each pipeline phase triggers an n8n webhook workflow.
3. n8n runs Claude CLI (via SSH to host) to process data.
4. n8n calls back to the Next.js API with results.
5. The callback handler stores results, transitions state, and triggers the next phase.
6. Approval gates pause the pipeline for human decisions.

---

## 3. The Pipeline — Phase by Phase

```
INGEST → ANALYZE → RESEARCH → SYNTHESIZE → PLAN → EXECUTE → MONITOR → DIAGNOSE → ITERATE
                                   |          |                            |
                                   v          v                            v
                             [Approval]  [Approval]                  [Approval]
                             approve     approve                    continue /
                             playbook    revision                    abandon?
```

### Phase 1: INGEST

**What happens:** Downloads the YouTube video's transcript using yt-dlp, then sends it to Claude for structured extraction.

**Produces:**
- Source document metadata (title, channel, business model type, time sensitivity)
- Extracted processes — each containing:
  - Steps with instructions, tips, and gotchas
  - Techniques with implementation guidance
  - Decision frameworks with options analysis
  - Common mistakes with consequences and fixes
  - Tools (required/optional with alternatives)
  - Metrics with values and citations
  - Assumptions with risk levels

**Human action:** None. Fully automated.

### Phase 2: ANALYZE

**What happens:** Evaluates each extracted process for business viability. Identifies gaps — missing information, unvalidated claims, or areas needing deeper investigation.

**Produces:**
- Gap report per process with a completeness score
- Individual gaps with severity (1-5), researchability rating, and status

**Human action:** None. Auto-triggered after INGEST.

### Phase 3: RESEARCH

**What happens:** For each researchable gap, searches for credible sources using Brave Search and YouTube Data API. Scores each source on a 5-signal credibility model.

**Produces:**
- Research dossiers per gap with sources, credibility scores, and synthesis notes
- Source conflicts where multiple sources disagree
- Coverage assessment (full, partial, tangential)

**Human action:** None. Auto-triggered after ANALYZE.

### Phase 4: SYNTHESIZE

**What happens:** Merges all extracted data, gap analysis, and research into an execution playbook — a step-by-step testing plan with budget cap, time budget, MVT (Minimum Viable Test), and success/failure thresholds.

**Produces:**
- Execution playbook with ordered steps
- Each step: action description, tools required, automation tier (full/semi/manual), cost estimate, success criteria
- MVT details: core assumption, test type, minimum sample size, threshold metrics
- Budget cap and time budget
- Abandon criteria (what triggers stopping)
- Optionally: A/B experiment variants

**Human action:** **Yes** — you must approve or reject the playbook via an approval gate.

### Phase 5: PLAN REVISION

**What happens:** When you approve a playbook, the system creates a **project** and a **revision**. The PLAN REVISION phase builds an n8n workflow definition that automates the playbook steps, assessing each step's automation capability against the tool registry.

**Produces:**
- Workflow JSON (n8n-compatible workflow definition)
- Automation assessment per step: which tool matches, whether credentials are available, automation status (ready/needs_setup/manual)
- Step counts: how many are fully automatable, partially automatable, or manual
- Estimated cost for the revision

**Human action:** **Yes** — you must approve the revision before it executes.

### Phase 6: EXECUTE

**What happens:** Runs the approved revision's workflow. Deploys the n8n workflow, activates it, and tracks execution of each step. Records spend against budget.

**Produces:**
- Execution log with per-step actions, results, and costs
- Artifacts from each step (URLs, screenshots, data)
- Budget authorization requests for expensive steps

**Human action:** Sometimes — budget authorization for high-cost steps.

### Phase 7: MONITOR

**What happens:** Collects performance data during the observation window. Enforces minimum observation periods per channel type (e.g., 72h for cold email, 7 days for paid landing pages).

**Produces:**
- Performance report with quantitative metrics (open rate, CTR, conversions, etc.)
- Qualitative signals (customer feedback, sentiment analysis)
- Slow-burn indicators (trends in subscribers, engagement, revenue)
- Data completeness classification

**Human action:** None. Waits for observation window to complete.

### Phase 8: DIAGNOSE

**What happens:** Analyzes performance against playbook thresholds. Detects regression (worse than prior iterations) and oscillation (alternating approaches without progress). Generates hypotheses.

**Produces:**
- Diagnosis report with classification: working, partial, not_working, insufficient_data
- Recommendation: tweak, pivot, research, or abandon
- Hypotheses ranked by confidence with supporting/contradicting evidence
- Change requests for the next iteration

**Human action:** **Yes** — you decide whether to continue iterating, abandon, or confirm success.

---

## 4. Projects, Revisions, and Iterations

### The Project Lifecycle

When you approve a playbook, the system creates a **project** — a container that tracks the entire lifecycle of testing a business idea.

```
Submission → Playbook Approved → Project Created
                                      |
                                      v
                               Revision v1 (PLAN → approve → EXECUTE → MONITOR → DIAGNOSE)
                                      |
                                      v (if iterating)
                               Revision v2 (new playbook → PLAN → approve → EXECUTE → ...)
                                      |
                                      v
                               Revision v3 ...
```

### Projects

A project tracks:
- **Status**: active, paused, completed, abandoned
- **Current revision**: which revision is active
- **Budget cap**: maximum spend (inherited from playbook)
- **Time budget**: maximum days to run
- **Iteration count**: how many revisions have been tried
- **Cumulative spend**: total USD spent across all revisions

### Revisions

Each iteration creates a new revision. A revision represents one complete attempt at executing a playbook:

- **Version**: auto-incrementing (v1, v2, v3, ...)
- **Parent revision**: which revision came before (for tracking lineage)
- **Workflow JSON**: the n8n workflow definition built during PLAN REVISION
- **n8n Workflow ID**: the deployed workflow's ID in n8n (after deployment)
- **Automation assessment**: per-step analysis of what can be automated
- **Estimated cost**: predicted cost for this revision

**Revision statuses:**
| Status | Meaning |
|--------|---------|
| `draft` | Just created, not yet planned |
| `planned` | PLAN REVISION completed, workflow JSON ready |
| `pending_approval` | Waiting for human approval |
| `approved` | Approved, ready to execute |
| `deployed` | Workflow deployed to n8n |
| `active` | Currently executing |
| `completed` | Execution finished |
| `superseded` | Replaced by a newer revision |
| `failed` | Execution or planning failed |

### Iteration Loop

After DIAGNOSE, the system recommends one of:
- **Tweak**: Small adjustments to the current approach → creates a new revision
- **Pivot**: Major change in strategy → creates a new revision with different playbook
- **Research**: Need more information → goes back to RESEARCH phase
- **Abandon**: The idea isn't viable → creates abandon confirmation gate

Each iteration increments the project's iteration count and creates a new revision that links back to its parent.

---

## 5. Pages and Navigation

The top navigation bar has four links:

| Link | Page | Purpose |
|------|------|---------|
| **Submit Idea** | `/submit` | Submit a new YouTube URL for processing |
| **Dashboard** | `/dashboard` | Overview of all submissions with status and pipeline progress |
| **Approvals** | `/approvals` | All pending approval gates with countdown timers |
| **Budget** | `/budget` | Per-submission and global spending overview |

Each submission also has a detail page at `/submissions/[id]`.

---

## 6. Submitting an Idea

### Using the Web UI

1. Navigate to `/submit`.
2. **YouTube URL** (required): Paste the full URL. Supports `youtube.com/watch?v=...` and `youtu.be/...` formats.
3. **Source** (dropdown): Select `Human` (manual submission) or `Automation` (submitted by a script/bot). Automation-sourced submissions may require review before processing.
4. **Annotations** (optional): Free-text notes to guide extraction. Examples:
   - "Focus on the pricing strategy"
   - "Assume beginner audience, ignore enterprise tips"
   - "This is about the dropshipping model specifically"
5. Click **Submit Idea**.

On success, you get a submission ID and a link to view its detail page.

### Using the API

```bash
curl -X POST http://localhost:3000/api/submissions \
  -H "Content-Type: application/json" \
  -d '{"url": "https://youtube.com/watch?v=abc123", "source": "human"}'
```

### Validations

| Check | Description |
|-------|-------------|
| **Duplicate check** | If the same URL is already being processed, you get a `DUPLICATE_URL` error with a link to the existing submission |
| **URL format** | Only YouTube URLs are accepted |
| **Rate limit** | Submissions are rate-limited per source type to prevent abuse |
| **Processing limit** | Only a limited number of submissions process concurrently; excess submissions queue automatically |

---

## 7. The Dashboard

The dashboard at `/dashboard` shows all submissions in a sortable, filterable table.

### Status Tabs

Filter submissions by clicking the status tabs:

| Tab | What It Shows |
|-----|--------------|
| All | Every submission |
| Queued | Waiting for a processing slot |
| Processing | Being extracted by n8n + Claude |
| Ingested | Extraction complete |
| Analyzed | Gap analysis done |
| Pending Review | Waiting for human approval (automation-sourced) |
| Executing | Playbook steps being run |
| Monitoring | Collecting performance data |
| Diagnosed | Diagnosis complete |
| Succeeded | Idea test concluded successfully |
| Abandoned | Idea test was stopped |
| Failed | Processing error |

### Pipeline Stepper

Each submission row includes a series of dots showing pipeline progress:

- **Green dots** = completed phases
- **Pulsing amber dot** = currently active phase
- **Gray dots** = future phases

### Pending Approvals Banner

If any approval gates are waiting for your response, an amber banner appears at the top:

> **N approvals pending** — [Review approvals]

Click the link to go to the Approvals page.

### Sorting

- Click **Avg Depth** column header to sort by extraction quality score.
- Click **Submitted** column header to sort by submission date.

### Auto-Refresh

The dashboard polls every 5 seconds for submission updates and every 15 seconds for approval gate counts. No manual refresh needed.

---

## 8. Submission Detail View

Click any submission row to see its full detail at `/submissions/[id]`.

### Header Card

Displays:
- Source title and channel name (linked to original YouTube video)
- Current status badge
- Source type and retry count
- Processing timestamps
- Error reason (if failed)

### Action Buttons

| Button | When Available | What It Does |
|--------|---------------|-------------|
| **Reprocess** | `failed`, `processing`, `queued` | Clears stale data, re-triggers INGEST |
| **Approve / Reject** | `pending_review` | Review and approve/reject automation-sourced submissions |
| **Analyze** | `ingested` or `approved` | Manually trigger ANALYZE for a specific process |

### Pipeline Stepper

A horizontal 8-step progress indicator:

```
INGEST → ANALYZE → RESEARCH → SYNTHESIZE → PLAN → EXECUTE → MONITOR → DIAGNOSE
  [x]      [x]        [x]          [o]       [ ]     [ ]       [ ]        [ ]
```

### Source Classification

If extraction metadata is available:
- Business model type (e.g., "SaaS", "E-commerce", "Agency")
- Classification confidence percentage
- Time sensitivity (evergreen, trending, time-boxed)
- Summary and category tags

### Extracted Processes

The core output of INGEST. Each process displays:

| Section | Content |
|---------|---------|
| **Name & Category** | With depth score progress bar (0-100%) |
| **Goal** | What this process achieves |
| **Steps** | Numbered instructions with tips (green) and gotchas (amber) |
| **Techniques** | Implementation details, when to use/avoid (collapsible) |
| **Decision Frameworks** | Options table with pros, cons, best-when (collapsible) |
| **Common Mistakes** | Mistake → consequence → fix (collapsible) |
| **Tools** | Required/optional badges with alternatives listed |
| **Metrics** | Values with citations |
| **Assumptions** | Risk level badges (high/medium/low) |

Multiple processes appear as tabs.

### Gap Analysis

Visible after ANALYZE. For each process:
- Completeness score (percentage)
- List of gaps with severity, researchability, and status
- Framework variant used for analysis

### Research Dossiers

Visible after RESEARCH. Per-gap research showing:
- Sources with credibility scores (5-signal composite)
- Coverage level (full, partial, tangential)
- Conflicts between sources with resolution notes
- Synthesis notes and overall coverage assessment

### Execution Playbook

Visible after SYNTHESIZE. Shows:
- MVT details: core assumption, test type, thresholds
- Step-by-step action plan with automation tier badges (full/semi/manual)
- Budget cap and time budget
- Approve/Reject controls

### Diagnosis

Visible after DIAGNOSE. Shows:
- **Classification**: working, partial, not_working, insufficient_data
- **Recommendation**: tweak, pivot, research, abandon
- Regression warning (if performance declined from prior iteration)
- Hypotheses ranked by confidence with evidence
- Proposed change requests

### Iteration Timeline

Chronological list of all state transitions and approval gate events for this submission.

### Execution Log

Expandable sections for:
- **Workflow Runs**: n8n execution status, duration, errors
- **API Costs**: Service calls with token counts, duration, estimated cost
- **Audit Trail**: Timestamped status changes

---

## 9. Approval Gates

The system never auto-approves spending or major decisions. It creates approval gates and waits for your response.

### Gate Types

| Gate Type | Badge Color | When It Appears | What You're Deciding |
|-----------|------------|----------------|---------------------|
| **Playbook Approval** | Blue | After SYNTHESIZE generates a playbook | Whether the testing plan is sound |
| **Revision Approval** | Blue | After PLAN REVISION builds a workflow | Whether the automation plan is correct and should execute |
| **Budget Authorization** | Yellow | Before an expensive execution step | Whether to authorize the spend amount |
| **Iteration Continuation** | Purple | After DIAGNOSE recommends tweak/pivot | Whether to iterate again |
| **Abandon Confirmation** | Red | When DIAGNOSE recommends abandoning | Whether to stop testing |
| **Threshold Extension** | Orange | When monitoring needs more time | Whether to extend observation |

### The Approvals Page (`/approvals`)

Shows all pending gates as cards with:
- **Gate type** badge (color-coded)
- **Payload details**: what the system is asking and relevant context
- **Countdown timer**: Gates expire after 72 hours. Timer turns amber under 1 hour, red when expired.
- **Submission link**: click to see full context
- **Approve / Reject buttons**

### What Happens When You Respond

**Playbook Approval:**
- **Approve** → System creates a project and revision → triggers PLAN REVISION → status becomes `planning`
- **Reject** → Submission stays in `synthesized` state. You can request a new synthesis.

**Revision Approval:**
- **Approve** → System creates execution log → triggers EXECUTE workflow → status becomes `executing`
- **Reject** → Revision marked as rejected. You can request a new plan.

**Iteration Continuation:**
- **Approve** → Triggers new SYNTHESIZE cycle → creates next iteration
- **Reject** → Iteration stops

**Abandon Confirmation:**
- **Approve** → Status becomes `abandoned` (or `succeeded` if it's a success confirmation)
- **Reject** → System creates an iteration continuation gate for you to choose direction

### Via API

```bash
# List pending gates
curl http://localhost:3000/api/approval-gates

# Filter by submission
curl "http://localhost:3000/api/approval-gates?submission_id=UUID"

# Approve a gate
curl -X POST http://localhost:3000/api/approval-gates/GATE_ID/respond \
  -H "Content-Type: application/json" \
  -d '{"action": "approve", "responded_by": "your-name"}'

# Reject a gate
curl -X POST http://localhost:3000/api/approval-gates/GATE_ID/respond \
  -H "Content-Type: application/json" \
  -d '{"action": "reject", "responded_by": "your-name"}'
```

---

## 10. Budget Management

### The Budget Page (`/budget`)

**Global overview** at the top:
- Total spend across all active submissions
- Total budget cap (sum of all playbook caps)
- Remaining budget
- Active submission count

**Per-submission cards** sorted by highest spend:
- Submission title/URL (linked to detail page)
- Status badge
- Budget cap, total spend, remaining
- Color-coded progress bar:
  - **Green**: < 70% of budget used
  - **Amber**: 70-90% used
  - **Red**: ≥ 90% used
- Iteration count

### Budget Safety Checks

The system enforces multiple budget protections:

1. **Per-playbook budget cap**: Each playbook defines `budget_cap_usd`. Steps that would exceed it are blocked.
2. **Budget authorization gates**: Steps above a cost threshold create a `budget_authorization` gate before proceeding.
3. **Cumulative spend check**: The state machine blocks new iterations if cumulative spend exceeds the budget cap.
4. **Abandon criteria**: Playbooks can define `max_total_spend_usd` — if exceeded, the system recommends abandoning.
5. **Project-level tracking**: Projects track cumulative spend across all revisions.

### Via API

```bash
curl http://localhost:3000/api/submissions/UUID/budget
```

Response:
```json
{
  "submissionId": "...",
  "budgetCapUsd": 500,
  "totalSpendUsd": 127.50,
  "totalIterations": 2,
  "remainingBudgetUsd": 372.50,
  "authorizations": [...]
}
```

---

## 11. Tool Registry and Automation Assessment

### What Is the Tool Registry?

The tool registry is a database table that maps abstract tool names to concrete n8n node types. When the PLAN REVISION phase assesses a playbook, it checks each step's required tools against this registry to determine what can be automated.

### Default Tools

| Tool | n8n Node Type | Capabilities |
|------|--------------|-------------|
| `google_sheets` | `n8n-nodes-base.googleSheets` | create_spreadsheet, read_rows, write_rows, append_rows, update_rows |
| `gmail` | `n8n-nodes-base.gmail` | send_email, read_email, create_draft, add_label |
| `http_request` | `n8n-nodes-base.httpRequest` | get, post, put, patch, delete |
| `stripe` | `n8n-nodes-base.stripe` | create_product, create_price, create_checkout_session, list_charges |
| `slack` | `n8n-nodes-base.slack` | send_message, update_message, upload_file, create_channel |
| `webhook` | `n8n-nodes-base.webhook` | receive_http |
| `schedule` | `n8n-nodes-base.scheduleTrigger` | cron, interval |
| `code` | `n8n-nodes-base.code` | javascript, python |
| `if` | `n8n-nodes-base.if` | conditional_branch |
| `set` | `n8n-nodes-base.set` | transform_data, set_values |

### Automation Assessment

For each playbook step, the system assesses:

| Assessment | Meaning |
|-----------|---------|
| **ready** | Tool found in registry AND credentials are available → fully automatable |
| **needs_setup** | Tool found but credentials not configured → automatable after setup |
| **manual** | No matching tool in registry → requires manual execution |

The tool matching is case-insensitive and normalizes underscores, spaces, and hyphens (e.g., `google_sheets`, `Google Sheets`, and `google-sheets` all match).

### Seeding the Tool Registry

```bash
cd web
node scripts/seed-tool-registry.mjs
```

This populates the `tool_registry` table with the default tools listed above. Run it once after initial setup.

---

## 12. Pipeline Status Reference

A submission progresses through these statuses:

| Status | Meaning | What Happens Next |
|--------|---------|------------------|
| `pending_validation` | Just submitted, being validated | Auto-advances to `queued` |
| `queued` | Waiting for a processing slot | Auto-advances to `processing` when slot opens |
| `processing` | n8n is downloading transcript and running Claude | Auto-advances to `ingested` on success |
| `ingested` | Processes extracted and stored | Auto-triggers ANALYZE |
| `analyzed` | Gap analysis complete | Auto-triggers RESEARCH |
| `pending_review` | Automation-sourced, needs human review | Waiting for approve/reject |
| `approved` | Reviewed and approved | Proceeds to ANALYZE |
| `researched` | Gap research complete | Auto-triggers SYNTHESIZE |
| `synthesized` | Playbook generated | Waiting for playbook approval gate |
| `planning` | PLAN REVISION building automation workflow | Waiting for revision approval gate |
| `executing` | Playbook steps being run | Auto-triggers MONITOR on completion |
| `monitoring` | Collecting performance data | Auto-triggers DIAGNOSE when observation window met |
| `diagnosed` | Diagnosis complete | Waiting for iterate decision gate |
| `succeeded` | Idea test concluded successfully (terminal) | Done |
| `abandoned` | Idea test was stopped (terminal) | Done |
| `rejected` | Human rejected during review (terminal) | Can resubmit |
| `unprocessable` | No executable processes found | Review source quality |
| `failed` | Processing error | Reprocess or investigate |

---

## 13. Auto-Advance Chain

Each phase automatically triggers the next. Here is the complete chain:

```
Submit URL
  │
  ▼
INGEST callback → status: ingested
  │
  ▼
ANALYZE auto-triggered → status: analyzed
  │
  ▼
RESEARCH auto-triggered → researches each gap
  │
  ▼
RESEARCH callback → status: researched → auto-triggers SYNTHESIZE
  │
  ▼
SYNTHESIZE callback → playbook created → approval gate created
  │
  ├─── [PAUSE — waiting for playbook approval] ◄──────────────────┐
  │                                                                 │
  ▼                                                                 │
Playbook approved → Project created → Revision v1 created          │
  │                                                                 │
  ▼                                                                 │
PLAN REVISION triggered → workflow JSON built                      │
  │                                                                 │
  ├─── [PAUSE — waiting for revision approval]                     │
  │                                                                 │
  ▼                                                                 │
Revision approved → Execution log created → EXECUTE triggered      │
  │                                                                 │
  ▼                                                                 │
EXECUTE callback → auto-triggers MONITOR                           │
  │                                                                 │
  ▼                                                                 │
MONITOR callback → auto-triggers DIAGNOSE                          │
  │                                                                 │
  ▼                                                                 │
DIAGNOSE callback → creates approval gate:                         │
  │                                                                 │
  ├── tweak/pivot → iteration_continuation gate [PAUSE]            │
  │     └── approved → new SYNTHESIZE cycle ────────────────────────┘
  │
  ├── abandon → abandon_confirmation gate [PAUSE]
  │     └── approved → ABANDONED (terminal)
  │
  ├── success → success confirmation gate [PAUSE]
  │     └── approved → SUCCEEDED (terminal)
  │
  └── research → auto-advance back to RESEARCH (no gate)
```

---

## 14. Safety Circuit Breakers

The system will force-recommend abandonment if any of these conditions are met:

| Condition | Default Threshold | Behavior |
|-----------|------------------|----------|
| **Iteration cap** | 5 iterations | Recommends abandon after N attempts |
| **Budget cap exceeded** | Per-playbook `budget_cap_usd` | Blocks new iterations |
| **Time budget deadline** | Per-playbook `time_budget_days` | Forces abandon across all non-terminal states |
| **Oscillation** | 3+ alternating recommendations | Detects tweak→pivot→tweak patterns |
| **Declining performance** | 3+ consecutive `not_working` | No improvement across iterations |

Even with these triggers, the system always creates an approval gate — it never auto-abandons. You always have the final say.

---

## 15. Manual Intervention

### Reprocess a Failed Submission

On the submission detail page, click **Reprocess**. This clears stale extraction data and re-triggers INGEST.

### Manually Trigger a Phase

```bash
# Trigger RESEARCH
curl -X POST http://localhost:3000/api/submissions/UUID/research

# Trigger SYNTHESIZE
curl -X POST http://localhost:3000/api/submissions/UUID/synthesize

# Trigger MONITOR
curl -X POST http://localhost:3000/api/executions/EXEC_ID/monitor

# Trigger DIAGNOSE
curl -X POST http://localhost:3000/api/executions/EXEC_ID/diagnose

# Trigger ITERATE decision
curl -X POST http://localhost:3000/api/submissions/UUID/iterate
```

### Approve/Reject a Playbook Directly

```bash
# Approve
curl -X POST http://localhost:3000/api/playbooks/PLAYBOOK_ID/approve \
  -H "Content-Type: application/json" \
  -d '{"approved_by": "your-name"}'

# Reject
curl -X POST http://localhost:3000/api/playbooks/PLAYBOOK_ID/reject \
  -H "Content-Type: application/json" \
  -d '{"reason": "Budget too high"}'
```

### Start Execution of an Approved Playbook

```bash
curl -X POST http://localhost:3000/api/playbooks/PLAYBOOK_ID/execute
```

### Check Submission State

```bash
# Current state and full history
curl http://localhost:3000/api/submissions/UUID/state

# Unified timeline of all events
curl http://localhost:3000/api/submissions/UUID/timeline
```

---

## 16. External Service Integrations

The EXECUTE phase can use external services to test business ideas. Each service is gated by environment variables — if the key isn't set, that service is gracefully unavailable.

| Service | Phase | Purpose | Required Env Vars |
|---------|-------|---------|------------------|
| **YouTube Data API v3** | RESEARCH | Search for related videos | `YOUTUBE_API_KEY` |
| **Brave Search** | RESEARCH | Web search for sources | `BRAVE_API_KEY` |
| **Webflow** | EXECUTE | Create landing pages | `WEBFLOW_API_TOKEN`, `WEBFLOW_SITE_ID` |
| **Instantly** | EXECUTE | Cold email campaigns | `INSTANTLY_API_KEY` |
| **Stripe** | EXECUTE, MONITOR | Payment links, revenue tracking | `STRIPE_SECRET_KEY` |
| **Meta Ads** | EXECUTE, MONITOR | Facebook/Instagram ads | `META_ACCESS_TOKEN`, `META_AD_ACCOUNT_ID` |
| **Google Ads** | EXECUTE, MONITOR | Google ad campaigns | `GOOGLE_ADS_*` (5 vars) |
| **PostHog** | MONITOR | Analytics and event tracking | `POSTHOG_API_KEY`, `POSTHOG_HOST` |

All services implement `isConfigured()` and `healthCheck()`. The system adapts playbooks based on which services are available.

---

## 17. Environment Configuration

### Required Variables (`.env.local`)

```bash
# Database connection (Supabase/PostgreSQL)
DATABASE_URL=postgresql://user:pass@localhost:6543/AutonomousBusiness

# n8n webhook integration
N8N_WEBHOOK_BASE_URL=http://localhost:5678
N8N_WEBHOOK_SECRET=your-webhook-secret

# n8n REST API (for workflow deployment)
N8N_API_URL=http://localhost:5678/api/v1
N8N_API_KEY=your-n8n-api-key
```

### Optional Variables (External Services)

```bash
# Phase 3 RESEARCH
YOUTUBE_API_KEY=
BRAVE_API_KEY=

# Phase 5 EXECUTE
WEBFLOW_API_TOKEN=
WEBFLOW_SITE_ID=
INSTANTLY_API_KEY=
STRIPE_SECRET_KEY=
META_ACCESS_TOKEN=
META_AD_ACCOUNT_ID=
GOOGLE_ADS_DEVELOPER_TOKEN=
GOOGLE_ADS_CLIENT_ID=
GOOGLE_ADS_CLIENT_SECRET=
GOOGLE_ADS_REFRESH_TOKEN=
GOOGLE_ADS_CUSTOMER_ID=

# Phase 6 MONITOR
POSTHOG_API_KEY=
POSTHOG_HOST=
```

### Infrastructure Requirements

| Component | Details |
|-----------|---------|
| **PostgreSQL** | `AutonomousBusiness` database on Supabase Docker (`supabase-db` container, port 6543 via pooler) |
| **n8n** | Workflow automation engine with SSH access to host for `yt-dlp` and `claude` CLI |
| **yt-dlp** | Installed on host (`python -m yt_dlp`) for YouTube transcript downloading |
| **Claude CLI** | Installed on host for extraction prompts (uses `claude-sonnet-4-6` model) |

---

## 18. API Reference

### Submissions

| Method | Endpoint | Description |
|--------|----------|-------------|
| `POST` | `/api/submissions` | Submit a new URL |
| `GET` | `/api/submissions` | List submissions (`?status=`, `?limit=`, `?offset=`, `?sort=`, `?dir=`) |
| `GET` | `/api/submissions/:id` | Get submission with all extracted data |
| `POST` | `/api/submissions/:id/reprocess` | Re-trigger INGEST |
| `POST` | `/api/submissions/:id/review` | Approve or reject (`{"action": "approve"}`) |
| `GET` | `/api/submissions/:id/logs` | Audit log, workflow runs, API costs |

### Pipeline Phases

| Method | Endpoint | Description |
|--------|----------|-------------|
| `POST` | `/api/processes/:id/analyze/callback` | ANALYZE callback (internal) |
| `POST` | `/api/submissions/:id/research` | Trigger RESEARCH |
| `GET` | `/api/submissions/:id/research` | Get research dossiers |
| `POST` | `/api/submissions/:id/synthesize` | Trigger SYNTHESIZE |
| `GET` | `/api/submissions/:id/synthesize` | List playbooks |
| `POST` | `/api/submissions/:id/iterate` | Trigger ITERATE decision |

### Playbooks

| Method | Endpoint | Description |
|--------|----------|-------------|
| `GET` | `/api/playbooks/:id` | Get playbook with steps |
| `POST` | `/api/playbooks/:id/approve` | Approve playbook |
| `POST` | `/api/playbooks/:id/reject` | Reject playbook |
| `POST` | `/api/playbooks/:id/execute` | Start execution |

### Revisions

| Method | Endpoint | Description |
|--------|----------|-------------|
| `POST` | `/api/revisions/:id/plan/callback` | PLAN REVISION callback (internal) |

### Executions

| Method | Endpoint | Description |
|--------|----------|-------------|
| `GET` | `/api/executions/:id` | Get execution log with actions |
| `POST` | `/api/executions/:id/callback` | EXECUTE callback (internal) |
| `POST` | `/api/executions/:id/monitor` | Trigger MONITOR |
| `POST` | `/api/executions/:id/monitor/callback` | MONITOR callback (internal) |
| `GET` | `/api/executions/:id/performance` | Get performance report |
| `POST` | `/api/executions/:id/diagnose` | Trigger DIAGNOSE |
| `POST` | `/api/executions/:id/diagnose/callback` | DIAGNOSE callback (internal) |

### Budget Authorizations

| Method | Endpoint | Description |
|--------|----------|-------------|
| `POST` | `/api/budget-authorizations/:id/approve` | Approve budget request |
| `POST` | `/api/budget-authorizations/:id/deny` | Deny budget request |

### Approval Gates

| Method | Endpoint | Description |
|--------|----------|-------------|
| `GET` | `/api/approval-gates` | List pending gates (`?submission_id=`) |
| `POST` | `/api/approval-gates/:id/respond` | Respond to gate (`{"action": "approve"}`) |

### State and Reporting

| Method | Endpoint | Description |
|--------|----------|-------------|
| `GET` | `/api/submissions/:id/state` | Current state + history |
| `GET` | `/api/submissions/:id/timeline` | Unified event timeline |
| `GET` | `/api/submissions/:id/budget` | Budget summary |
| `GET` | `/api/submissions/:id/diagnosis` | All diagnosis reports |

---

## 19. Troubleshooting

### Submission stuck in "processing"

The dashboard shows a warning after 5 minutes.

**Causes:** n8n workflow failed, yt-dlp couldn't download transcript, Claude CLI timed out.

**Fix:** Click **Reprocess** on the submission detail page.

### Submission failed with "n8n extraction error"

**Fix:** Check the Execution Log section on the detail page for the error message. Then click **Reprocess**.

### "No executable processes detected"

The video didn't contain actionable business processes. Status becomes `unprocessable`.

**Fix:** Expected for purely motivational or off-topic videos. Try a different video.

### Approval gate expired

You didn't respond within 72 hours.

**Fix:** Manually re-trigger the phase:
```bash
curl -X POST http://localhost:3000/api/submissions/UUID/iterate
```

### Submission stuck in "planning"

The PLAN REVISION workflow failed or hasn't called back.

**Fix:** Check n8n for the plan-revision workflow execution status. If it failed, you may need to re-trigger by creating a new approval gate for the playbook.

### Revision stuck in "planned" with no approval gate

The PLAN REVISION callback succeeded but didn't create the approval gate.

**Fix:** Check the `approval_gates` table for the submission. You can manually create a `revision_approval` gate or re-trigger the plan revision callback.

### "Budget cap exceeded" — forced abandon

Spending exceeded the playbook budget cap.

**Fix:** Respond to the abandon confirmation gate. If you reject, you'll need to approve a new playbook with a higher budget cap.

### Pipeline stopped progressing

Check in order:
1. **Approvals page**: Is there a pending gate?
2. **Submission state**: `curl http://localhost:3000/api/submissions/UUID/state`
3. **n8n**: Is the instance running at `http://localhost:5678`?
4. **Logs**: Check the Execution Log section on the detail page.

### Observation window not met

MONITOR enforces minimum observation periods:

| Channel Type | Minimum Window |
|-------------|---------------|
| Cold email | 72 hours |
| Landing page (paid traffic) | 7 days |
| Organic content | 14 days |
| Outbound DMs | 5 days |
| Default | 3 days |

This is by design — premature diagnosis leads to false conclusions.

### A/B Testing (Experiments)

When SYNTHESIZE detects conflicting approaches, it creates a `playbook_experiment` with variant playbooks (A, B, control). Each variant gets its own execution log and performance report. The diagnosis phase compares variant performance to pick a winner.

---

## 20. Glossary

| Term | Definition |
|------|-----------|
| **MVT** | Minimum Viable Test — the smallest, cheapest experiment that validates or invalidates the core assumption |
| **Approval Gate** | A pause point where the system asks for human judgment before proceeding |
| **Playbook** | A versioned step-by-step testing plan with budget, timeline, and success criteria |
| **Project** | A container tracking the full lifecycle of testing a business idea, owning all revisions |
| **Revision** | A versioned snapshot of an execution plan with n8n workflow JSON and automation assessment |
| **Tool Registry** | Database table mapping tool names to n8n node types for automation assessment |
| **Dossier** | Research package for a specific gap, containing scored sources and synthesis notes |
| **Depth Score** | 0-100% measure of how thoroughly a process was explained in the source video |
| **Credibility Score** | 0-100% composite score for a research source based on 5 signals |
| **Oscillation** | Alternating between approaches (tweak/pivot/tweak) without progress — triggers abandon recommendation |
| **Regression** | When current iteration metrics are >10% worse than a prior iteration |
| **Circuit Breaker** | Safety mechanism that forces abandon recommendation after repeated failures |
| **Automation Assessment** | Per-step analysis of whether a playbook action can be automated via n8n |
| **Observation Window** | Minimum time to collect data before diagnosing results, varies by channel type |
