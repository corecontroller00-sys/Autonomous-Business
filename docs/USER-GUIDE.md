# Autonomous Business Idea Testing Agent -- User Guide

## What This Tool Does

The Autonomous Business Idea Testing Agent takes a YouTube video URL containing a business idea and runs it through an 8-phase pipeline that extracts, analyzes, researches, plans, tests, monitors, diagnoses, and iterates on the idea -- autonomously, with human approval gates at critical decision points.

You submit a URL. The system does the rest, pausing only when it needs your judgment (approve a playbook, authorize spending, confirm whether to continue or abandon).

---

## Table of Contents

1. [Quick Start](#1-quick-start)
2. [The 8-Phase Pipeline](#2-the-8-phase-pipeline)
3. [Pages and Navigation](#3-pages-and-navigation)
4. [Submitting an Idea](#4-submitting-an-idea)
5. [The Dashboard](#5-the-dashboard)
6. [Submission Detail View](#6-submission-detail-view)
7. [Approval Gates](#7-approval-gates)
8. [Budget Management](#8-budget-management)
9. [Pipeline Status Reference](#9-pipeline-status-reference)
10. [Auto-Advance Chain](#10-auto-advance-chain)
11. [Manual Intervention](#11-manual-intervention)
12. [External Service Integrations](#12-external-service-integrations)
13. [Environment Configuration](#13-environment-configuration)
14. [API Reference](#14-api-reference)
15. [Troubleshooting](#15-troubleshooting)

---

## 1. Quick Start

1. Start the application:
   ```bash
   cd web
   npm run dev
   ```
2. Open `http://localhost:3000` in your browser.
3. Click **Submit Idea** in the nav bar.
4. Paste a YouTube URL and click **Submit Idea**.
5. Watch the pipeline progress on the **Dashboard** or the **Submission Detail** page.
6. Respond to approval gates on the **Approvals** page when the system needs your decision.

The system runs autonomously between approval gates. Each phase auto-advances to the next when it completes.

---

## 2. The 8-Phase Pipeline

```
INGEST --> ANALYZE --> RESEARCH --> SYNTHESIZE --> EXECUTE --> MONITOR --> DIAGNOSE --> ITERATE
                                       |                                      |
                                       v                                      v
                                 [Approval Gate]                    [Approval Gate]
                                 approve playbook               continue / abandon?
```

| Phase | What Happens | Human Action Needed? |
|-------|-------------|---------------------|
| **INGEST** | Downloads YouTube transcript via yt-dlp, sends to Claude for extraction. Produces structured processes (steps, techniques, frameworks, metrics, assumptions). | No |
| **ANALYZE** | Evaluates each extracted process for business viability. Identifies gaps in the business plan. | No |
| **RESEARCH** | For each gap found, searches for credible sources (YouTube, blogs, forums). Scores sources on a 5-signal credibility model. | No |
| **SYNTHESIZE** | Merges all data into an execution playbook -- a step-by-step testing plan with MVT (Minimum Viable Test), budget cap, and success/failure thresholds. May create A/B experiments with variant playbooks. | **Yes** -- approve/reject the playbook |
| **EXECUTE** | Carries out the playbook steps using integrated services (landing pages, email campaigns, ads, payment links). Tracks spend against budget. | Sometimes -- budget authorization for expensive steps |
| **MONITOR** | Collects performance data (metrics, qualitative signals, slow-burn indicators). Enforces minimum observation windows per channel type. | No |
| **DIAGNOSE** | Analyzes performance against thresholds. Detects regression and oscillation. Generates hypotheses and change requests. Recommends: tweak, pivot, more research, or abandon. | No |
| **ITERATE** | Evaluates diagnosis and creates an approval gate. The loop continues (back to SYNTHESIZE) or terminates (SUCCEEDED / ABANDONED). | **Yes** -- approve continuation or confirm abandon |

---

## 3. Pages and Navigation

The top nav bar has four links:

| Link | Page | Purpose |
|------|------|---------|
| **Submit Idea** | `/submit` | Submit a new YouTube URL for processing |
| **Dashboard** | `/dashboard` | Overview of all submissions with status, pipeline progress, and filters |
| **Approvals** | `/approvals` | All pending approval gates with countdown timers and approve/reject actions |
| **Budget** | `/budget` | Per-submission and global spend overview |

Each submission also has a detail page at `/submissions/[id]`.

---

## 4. Submitting an Idea

### Using the Web UI

1. Navigate to `/submit`.
2. **YouTube URL** (required): Paste the full URL. Supports `youtube.com/watch?v=...` and `youtu.be/...` formats.
3. **Source** (dropdown): Select `Human` (manual submission) or `Automation` (submitted by a script/bot). Sources flagged as `Automation` may require review before processing.
4. **Annotations** (optional): Free-text notes to guide extraction. Examples:
   - "Focus on the pricing strategy"
   - "Assume beginner audience, ignore enterprise tips"
   - "This is about the dropshipping model specifically"
5. Click **Submit Idea**.

On success, you get a submission ID and a link to view its status.

### Using the API

```bash
curl -X POST http://localhost:3000/api/submissions \
  -H "Content-Type: application/json" \
  -d '{"url": "https://youtube.com/watch?v=abc123", "source": "human"}'
```

### Validations

- **Duplicate check**: If the same URL is already being processed, you'll get a `DUPLICATE_URL` error with a link to the existing submission.
- **URL format**: Only YouTube URLs are supported.
- **Rate limit**: Submissions are rate-limited to prevent abuse.
- **Processing limit**: Only a limited number of submissions process concurrently. Excess submissions queue automatically and drain as slots open.

---

## 5. The Dashboard

The dashboard at `/dashboard` shows all submissions in a sortable, filterable table.

### Status Tabs

Filter submissions by clicking the status tabs:

- **All** -- every submission
- **Queued** -- waiting for a processing slot
- **Processing** -- actively being extracted by n8n + Claude
- **Ingested** -- extraction complete, processes stored
- **Pending Review** -- waiting for human approval (automation-sourced)
- **Failed** -- processing error occurred
- **Executing** -- playbook steps being run
- **Monitoring** -- collecting performance data
- **Diagnosed** -- diagnosis complete, awaiting next decision
- **Succeeded** -- idea test concluded successfully
- **Abandoned** -- idea test was stopped

### Pipeline Stepper

Each submission row includes a series of small dots showing pipeline progress:

- **Green dots** = completed phases
- **Pulsing amber dot** = currently active phase
- **Gray dots** = future phases

### Pending Approvals Banner

If any approval gates are waiting for your response, an amber banner appears at the top:

> **N approvals pending** -- [Review approvals]

Click the link to go to the Approvals page.

### Sorting

- Click **Avg Depth** column header to sort by extraction quality.
- Click **Submitted** column header to sort by date.

### Auto-Refresh

The dashboard polls every 5 seconds for updates. No manual refresh needed.

---

## 6. Submission Detail View

Click any submission row (or the **View** button) to see its full detail at `/submissions/[id]`.

### Header Card

Shows:
- Source title and channel name (linked to original YouTube video)
- Current status badge
- Source type and retry count
- Processing timestamps
- Error reason (if failed)

### Action Buttons

- **Reprocess**: Available when status is `failed`, `processing`, or `queued`. Clears stale data and re-triggers the INGEST pipeline.
- **Approve / Reject**: Available when status is `pending_review`.

### Pipeline Stepper

A horizontal 8-step progress indicator at the top of the page:

```
INGEST -> ANALYZE -> RESEARCH -> SYNTHESIZE -> EXECUTE -> MONITOR -> DIAGNOSE -> DONE
  [x]      [x]        [x]          [o]          [ ]       [ ]        [ ]       [ ]
```

### Source Classification

If extraction metadata is available, shows:
- Business model type (e.g., "SaaS", "E-commerce")
- Classification confidence percentage
- Time sensitivity (evergreen, trending, time-boxed)
- Summary and category tags

### Extracted Processes

The core output of INGEST. Each process shows:
- **Name and category** with a depth score bar
- **Goal** statement
- **Steps** with numbered instructions, tips (green), and gotchas (amber)
- **Techniques** (collapsible) with implementation details and when-to-use guidance
- **Decision Frameworks** (collapsible) with options table (pros, cons, best-when)
- **Common Mistakes** (collapsible) with consequences and fixes
- **Tools** with required/optional badges and alternatives
- **Claimed Metrics** table with values and citations
- **Assumptions** with risk level badges (high/medium/low)

If multiple processes were extracted, they appear as tabs.

### Research Dossiers

Visible after RESEARCH phase completes. Shows per-gap research with:
- Sources and their credibility scores (5-signal model)
- Coverage level (full, partial, tangential)
- Conflicts between sources
- Synthesis notes

### Execution Playbook

Visible after SYNTHESIZE completes. Shows:
- MVT (Minimum Viable Test) details: core assumption, test type, thresholds
- Step-by-step action plan with automation tier badges (full/semi/manual)
- Budget cap and time budget
- Approve/Reject controls

### Diagnosis

Visible after DIAGNOSE completes. Shows:
- **Classification**: working, partial, not_working, insufficient_data
- **Recommendation**: tweak, pivot, research, abandon
- Regression warning (if current iteration is worse than prior)
- Hypotheses ranked by confidence with evidence
- Proposed change requests

### Iteration Timeline

Chronological list of all state transitions and approval gate events for this submission.

### Execution Log

At the bottom, expandable sections for:
- **Workflow Runs**: n8n execution status, duration, errors
- **API Costs**: Service calls, duration, estimated cost
- **Audit Trail**: Timestamped status changes

---

## 7. Approval Gates

The system never auto-approves spending or major decisions. It creates approval gates and waits for your response.

### Gate Types

| Gate Type | When It Appears | What You're Deciding |
|-----------|----------------|---------------------|
| **Playbook Approval** | After SYNTHESIZE generates a playbook | Whether the testing plan is sound and should be executed |
| **Budget Authorization** | Before an expensive execution step | Whether to authorize the specific spend amount |
| **Iteration Continuation** | After DIAGNOSE recommends tweak/pivot | Whether to proceed with another iteration |
| **Abandon Confirmation** | When DIAGNOSE recommends abandoning, or safety limits triggered | Whether to stop testing this idea |
| **Threshold Extension** | When monitoring needs more time | Whether to extend the observation window |

### The Approvals Page (`/approvals`)

Shows all pending gates as cards, each with:
- **Gate type** badge (color-coded)
- **Payload details**: what the system is asking, why, relevant context (cost, risk, classification)
- **Countdown timer**: Each gate expires after 72 hours. The timer turns red when under 1 hour.
- **Submission link**: Click to see full context
- **Approve / Reject buttons**

### Responding to a Gate

**Approve**: The system proceeds with the recommended action.
- Approving a playbook triggers EXECUTE.
- Approving iteration continuation triggers a new SYNTHESIZE cycle.
- Approving abandon confirmation marks the idea as ABANDONED.

**Reject**: The system pauses.
- Rejecting a playbook keeps the submission in SYNTHESIZED state. You can manually trigger a new synthesis or review the playbook on the submission detail page.
- Rejecting abandonment means you want to continue -- the system awaits further direction.
- Rejecting iteration means you want to stop iterating.

### 72-Hour Expiration

Gates that receive no response within 72 hours are automatically marked as `expired`. The pipeline pauses at that point. You can manually re-trigger the iterate decision via the API to create a new gate.

### Via API

```bash
# List pending gates
curl http://localhost:3000/api/approval-gates

# Filter by submission
curl http://localhost:3000/api/approval-gates?submission_id=UUID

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

## 8. Budget Management

### The Budget Page (`/budget`)

Shows a global overview at the top:
- **Total spend** across all submissions
- **Total budget cap** (sum of all playbook caps)
- **Remaining budget**
- **Active submissions count**

Below that, per-submission cards sorted by highest spend, each showing:
- Submission title/URL (linked)
- Status badge
- Budget cap, total spend, remaining
- Color-coded progress bar:
  - **Green**: < 50% of budget used
  - **Amber**: 50-80% used
  - **Red**: > 80% used
- Number of execution iterations

### Budget Safety Checks

The system enforces multiple budget protections:

1. **Per-playbook budget cap**: Each playbook has a `budget_cap_usd`. Execution steps that would exceed it are blocked.
2. **Budget authorization gates**: Steps above a cost threshold create a `budget_authorization` approval gate before proceeding.
3. **Cumulative spend check**: The orchestrator state machine blocks new iterations if cumulative spend exceeds the budget cap.
4. **Abandon criteria**: Playbooks can define `max_total_spend_usd` in abandon criteria -- if exceeded, the system recommends abandoning.

### Via API

```bash
# Get budget for a specific submission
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

## 9. Pipeline Status Reference

A submission progresses through these statuses:

| Status | Meaning | What to Expect Next |
|--------|---------|-------------------|
| `pending_validation` | Just submitted, being validated | Auto-advances to `queued` |
| `queued` | Waiting for processing slot | Auto-advances to `processing` when slot opens |
| `processing` | n8n is downloading transcript and running Claude extraction | Auto-advances to `ingested` on success |
| `ingested` | Processes extracted and stored | Auto-advances to ANALYZE |
| `pending_review` | Automation-sourced, needs human review | Waiting for you to approve/reject |
| `approved` | Reviewed and approved | Proceeds to ANALYZE |
| `researched` | Gap research complete | Auto-advances to SYNTHESIZE |
| `synthesized` | Playbook generated | Waiting for playbook approval gate |
| `executing` | Playbook steps being run | Auto-advances to MONITOR on completion |
| `monitoring` | Collecting performance data | Auto-advances to DIAGNOSE when observation window met |
| `diagnosed` | Diagnosis complete | Waiting for iterate decision / approval gate |
| `succeeded` | Idea test concluded successfully (final) | Done |
| `abandoned` | Idea test was stopped (final) | Done |
| `rejected` | Human rejected during review (final for this round) | Can resubmit |
| `unprocessable` | No executable processes found in video | Review source quality |
| `failed` | Processing error | Reprocess or investigate |

---

## 10. Auto-Advance Chain

Each phase automatically triggers the next. Here is the complete chain:

```
Submit URL
  |
  v
INGEST callback --> status: ingested
  |
  v
ANALYZE auto-triggered --> status: researched (after analysis + gap report)
  |
  v
RESEARCH auto-triggered --> researches each gap
  |
  v
RESEARCH callback --> status: researched, auto-triggers SYNTHESIZE
  |
  v
SYNTHESIZE callback --> playbook created, approval gate created
  |
  [PAUSE - waiting for playbook approval]
  |
  v
Playbook approved --> EXECUTE triggered
  |
  v
EXECUTE callback (all steps done) --> auto-triggers MONITOR
  |
  v
MONITOR callback --> auto-triggers DIAGNOSE
  |
  v
DIAGNOSE callback --> auto-triggers ITERATE decision
  |
  v
ITERATE creates approval gate:
  - tweak/pivot --> iteration_continuation gate [PAUSE]
  - abandon --> abandon_confirmation gate [PAUSE]
  - success --> success confirmation gate [PAUSE]
  - research --> auto-advance back to ANALYZE (no gate)
  |
  [PAUSE - waiting for human decision]
  |
  v
Gate approved:
  - iteration_continuation approved --> SYNTHESIZE (new iteration)
  - abandon_confirmation approved --> ABANDONED (terminal)
  - success confirmed --> SUCCEEDED (terminal)
```

### Safety Circuit Breakers

The system will force-recommend abandonment if:
- **Iteration cap reached** (default: 5 iterations)
- **Budget cap exceeded**
- **Time budget deadline passed**
- **Oscillation detected**: alternating recommendations for 3+ iterations (tweak -> pivot -> tweak)
- **Declining performance**: 3+ consecutive iterations classified as `not_working`

Even with these triggers, the system still creates an approval gate -- it never auto-abandons.

---

## 11. Manual Intervention

While the pipeline runs autonomously, you can intervene at any point:

### Reprocess a Failed Submission

On the submission detail page, click **Reprocess**. This clears stale extraction data and re-triggers INGEST.

### Manually Trigger a Phase

Use the API to manually trigger any phase:

```bash
# Trigger RESEARCH for a submission
curl -X POST http://localhost:3000/api/submissions/UUID/research

# Trigger SYNTHESIZE
curl -X POST http://localhost:3000/api/submissions/UUID/synthesize

# Trigger MONITOR for an execution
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

## 12. External Service Integrations

The EXECUTE phase can use real external services to test business ideas. Each service is gated by environment variables -- if the key isn't set, that service is gracefully unavailable (not an error).

| Service | Used In | Purpose | Env Vars |
|---------|---------|---------|----------|
| **YouTube Data API v3** | RESEARCH | Search for related videos and channels | `YOUTUBE_API_KEY` |
| **Brave Search** | RESEARCH | Web search for blog posts, forums, articles | `BRAVE_API_KEY` |
| **Webflow** | EXECUTE | Create landing pages for MVT | `WEBFLOW_API_TOKEN`, `WEBFLOW_SITE_ID` |
| **Instantly** | EXECUTE | Cold email campaigns | `INSTANTLY_API_KEY` |
| **Stripe** | EXECUTE, MONITOR | Create payment links, track revenue | `STRIPE_SECRET_KEY` |
| **Meta Ads** | EXECUTE, MONITOR | Facebook/Instagram ad campaigns | `META_ACCESS_TOKEN`, `META_AD_ACCOUNT_ID` |
| **Google Ads** | EXECUTE, MONITOR | Google ad campaigns | `GOOGLE_ADS_DEVELOPER_TOKEN`, `GOOGLE_ADS_CLIENT_ID`, `GOOGLE_ADS_CLIENT_SECRET`, `GOOGLE_ADS_REFRESH_TOKEN`, `GOOGLE_ADS_CUSTOMER_ID` |
| **PostHog** | MONITOR | Analytics and event tracking | `POSTHOG_API_KEY`, `POSTHOG_HOST` |

### Checking Service Status

All services implement `isConfigured()` (checks env vars are present) and `healthCheck()` (verifies API connectivity). The system adapts its playbooks based on which services are available.

---

## 13. Environment Configuration

### Required Variables (`.env.local`)

```bash
# Database connection (Supabase/PostgreSQL)
DATABASE_URL=postgresql://user:pass@localhost:6543/AutonomousBusiness

# n8n webhook integration
N8N_WEBHOOK_BASE_URL=http://localhost:5678
N8N_WEBHOOK_SECRET=your-webhook-secret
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

- **PostgreSQL**: The `AutonomousBusiness` database on the Supabase Docker instance (`supabase-db` container, port 6543 via pooler).
- **n8n**: Workflow automation engine with SSH access to the host machine for running `yt-dlp` and `claude` CLI.
- **yt-dlp**: Installed on the host (`python -m yt_dlp`) for YouTube transcript downloading.
- **Claude CLI**: Installed on the host for running extraction prompts (`claude-sonnet-4-6` model).

---

## 14. API Reference

### Submissions

| Method | Endpoint | Description |
|--------|----------|-------------|
| `POST` | `/api/submissions` | Submit a new URL |
| `GET` | `/api/submissions` | List submissions (supports `?status=`, `?limit=`, `?offset=`, `?sort=`, `?dir=`) |
| `GET` | `/api/submissions/:id` | Get submission with all extracted processes |
| `POST` | `/api/submissions/:id/reprocess` | Re-trigger INGEST |
| `POST` | `/api/submissions/:id/review` | Approve or reject (body: `{"action": "approve"}`) |
| `GET` | `/api/submissions/:id/logs` | Audit log, workflow runs, API costs |

### Pipeline Phases

| Method | Endpoint | Description |
|--------|----------|-------------|
| `POST` | `/api/submissions/:id/research` | Trigger RESEARCH |
| `GET` | `/api/submissions/:id/research` | Get research dossiers |
| `POST` | `/api/submissions/:id/research/callback` | n8n callback (internal) |
| `POST` | `/api/submissions/:id/synthesize` | Trigger SYNTHESIZE |
| `GET` | `/api/submissions/:id/synthesize` | List playbooks |
| `POST` | `/api/submissions/:id/synthesize/callback` | n8n callback (internal) |
| `POST` | `/api/submissions/:id/iterate` | Trigger ITERATE decision |

### Playbooks

| Method | Endpoint | Description |
|--------|----------|-------------|
| `GET` | `/api/playbooks/:id` | Get playbook with steps |
| `POST` | `/api/playbooks/:id/approve` | Approve playbook for execution |
| `POST` | `/api/playbooks/:id/reject` | Reject playbook |
| `POST` | `/api/playbooks/:id/execute` | Start executing an approved playbook |

### Executions

| Method | Endpoint | Description |
|--------|----------|-------------|
| `GET` | `/api/executions/:id` | Get execution log with actions |
| `POST` | `/api/executions/:id/callback` | n8n action callback (internal) |
| `POST` | `/api/executions/:id/monitor` | Trigger MONITOR |
| `POST` | `/api/executions/:id/monitor/callback` | n8n callback (internal) |
| `GET` | `/api/executions/:id/performance` | Get performance report |
| `POST` | `/api/executions/:id/diagnose` | Trigger DIAGNOSE |
| `POST` | `/api/executions/:id/diagnose/callback` | n8n callback (internal) |

### Budget Authorizations

| Method | Endpoint | Description |
|--------|----------|-------------|
| `POST` | `/api/budget-authorizations/:id/approve` | Approve budget request |
| `POST` | `/api/budget-authorizations/:id/deny` | Deny budget request |

### Approval Gates

| Method | Endpoint | Description |
|--------|----------|-------------|
| `GET` | `/api/approval-gates` | List pending gates (supports `?submission_id=`) |
| `POST` | `/api/approval-gates/:id/respond` | Respond to gate (body: `{"action": "approve"}`) |

### State and Reporting

| Method | Endpoint | Description |
|--------|----------|-------------|
| `GET` | `/api/submissions/:id/state` | Current state + full state history |
| `GET` | `/api/submissions/:id/timeline` | Unified event timeline |
| `GET` | `/api/submissions/:id/budget` | Budget summary |
| `GET` | `/api/submissions/:id/diagnosis` | All diagnosis reports |

---

## 15. Troubleshooting

### Submission stuck in "processing"

The dashboard shows a warning after 5 minutes. Causes:
- n8n workflow failed silently
- yt-dlp couldn't download the transcript
- Claude CLI timed out

**Fix**: Click **Reprocess** on the submission detail page. This clears stale data and retries.

### Submission failed with "n8n extraction error"

The n8n workflow encountered an error (network issue, Claude rate limit, etc.).

**Fix**: Check the Execution Log section on the submission detail page for the specific error. Then click **Reprocess**.

### "No executable processes detected"

The video didn't contain actionable business processes. Status becomes `unprocessable`.

**Fix**: This is expected for videos that are purely motivational, opinion-based, or off-topic. Try a different video.

### Approval gate expired

You didn't respond within 72 hours.

**Fix**: Use the API to manually trigger the phase again:
```bash
# For iterate decisions
curl -X POST http://localhost:3000/api/submissions/UUID/iterate
```

### "Budget cap exceeded" -- forced abandon

The system detected spending has exceeded the playbook budget cap and recommends abandoning.

**Fix**: Respond to the abandon confirmation gate. If you approve, the idea is abandoned. If you reject, you're indicating you want to continue despite the budget -- you'll need to approve a new playbook with a higher budget cap.

### Pipeline stopped progressing

Check:
1. **Approvals page**: Is there a pending gate you haven't responded to?
2. **Submission state**: `curl http://localhost:3000/api/submissions/UUID/state` -- check the current state and last trigger.
3. **n8n**: Is the n8n instance running? Check `http://localhost:5678`.
4. **Logs**: Check the submission detail page Execution Log section.

### Observation window not met

MONITOR enforces minimum observation periods:
- Cold email: 72 hours
- Landing page (paid traffic): 7 days
- Organic content: 14 days
- Outbound DMs: 5 days
- Default: 3 days

The system won't advance to DIAGNOSE until the window is met. This is by design -- premature diagnosis leads to false conclusions.

### A/B Testing (Experiments)

When SYNTHESIZE detects conflicting approaches, it may create a `playbook_experiment` with variant playbooks (A, B, control). Each variant gets its own execution log and performance report. The diagnosis phase compares variant performance to pick a winner.

---

## Observation Windows by Channel

| Channel Type | Minimum Window | Rationale |
|-------------|---------------|-----------|
| Cold email | 72 hours | Allow time for opens, replies, follow-ups |
| Landing page (paid) | 7 days | Statistical significance needs traffic volume |
| Organic content | 14 days | SEO/social distribution is slow |
| Outbound DMs | 5 days | Response cycles for direct messages |
| Default | 3 days | Minimum for any channel |

---

## Glossary

| Term | Definition |
|------|-----------|
| **MVT** | Minimum Viable Test -- the smallest, cheapest experiment that can validate or invalidate the core assumption |
| **Approval Gate** | A pause point where the system asks for human judgment before proceeding |
| **Playbook** | A versioned step-by-step testing plan with budget, timeline, and success criteria |
| **Dossier** | Research package for a specific gap, containing scored sources and synthesis notes |
| **Depth Score** | 0-100% measure of how thoroughly a process was explained in the source video |
| **Credibility Score** | 0-100% composite score for a research source, based on 5 signals: verifiable outcomes, practitioner indicators, cross-source corroboration, recency, and engagement quality |
| **Oscillation** | When the system alternates between approaches (tweak/pivot/tweak) without progress -- triggers abandon recommendation |
| **Regression** | When current iteration metrics are >10% worse than a prior iteration |
| **Circuit Breaker** | Safety mechanism that forces abandon recommendation after repeated failures |
