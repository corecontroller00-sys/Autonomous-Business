# Stage 5: EXECUTE — Execution Agent

## Purpose

Actually carry out the steps in the playbook, starting with the minimum viable test.

## Inputs

- The Execution Playbook (approved by human)
- Access to execution tools (see Tech Stack below)
- Budget authorization from the Budget Controller

## Responsibilities

- Execute steps in order, starting with the MVT
- For each step, determine if it can be automated or requires human-in-the-loop
- Create real artifacts: landing pages, email sequences, ad copy, outreach messages, lead lists, content drafts, etc.
- Track every action taken with timestamps and parameters (for later diagnosis)
- Pause and request human input when it encounters something it can't automate
- **Before every action that costs money or creates external state**, submit a Budget Authorization Request
- **Before every action that handles PII**, verify compliance with data handling rules
- Handle rate limits and platform ToS by respecting configured rate ceilings per API

## Automation Tiers

| Tier | Description | Examples | Approval Required |
|------|-------------|---------|-------------------|
| Fully Automated | Agent does it end-to-end | Writing copy, building landing pages via API, generating lead lists from public data | No (pre-approved actions only) |
| Semi-Automated | Agent prepares, human approves | Sending emails, running ads, publishing content, any action involving money | Yes — human reviews and clicks "approve" |
| Manual with Guidance | Agent tells you exactly what to do | Phone calls, in-person meetings, platform-specific actions with no API | Yes — human executes with agent instructions |

## Budget Authorization Flow

```
Execution Agent wants to spend money
  │
  ▼
Budget Controller checks:
  1. step_cost ≤ remaining iteration budget?     → No → DENY
  2. cumulative_spend ≤ idea budget cap?          → No → DENY
  3. global_spend ≤ global budget pool?           → No → DENY
  4. action in approved playbook?                  → No → DENY
  5. requires human approval (Tier 1)?             → Yes → QUEUE for human
  │
  ▼ All checks pass
AUTHORIZE with authorization_id
  │
  ▼
Execute action → report actual_cost → Budget Controller updates all tallies
```

## Output

An **Execution Log** — a timestamped record of every action taken, every artifact created, and every external interaction initiated.

### Execution Log Schema

```typescript
interface ExecutionLog {
  id: string;                          // UUID
  playbook_id: string;                // FK → ExecutionPlaybook.id
  playbook_version: number;
  iteration_number: number;            // ≥ 1
  started_at: string;                  // ISO 8601
  completed_at: string | null;
  actions: Array<{
    id: string;                        // UUID
    step_id: string;                   // FK → ExecutionPlaybook.steps[].id
    timestamp: string;                 // ISO 8601
    action_taken: string;
    parameters: Record<string, any>;
    artifacts_created: Array<{
      type: string;                    // "landing_page" | "email_sequence" | "ad_creative" | etc.
      url_or_path: string;
      created_at: string;
    }>;
    result: "success" | "partial" | "failed" | "skipped" | "blocked";
    error_detail: string | null;
    cost_usd: number;                  // actual cost, ≥ 0
    duration_seconds: number;
    pii_handled: boolean;
    budget_authorization_id: string | null;
  }>;
  total_spend_usd: number;            // sum of all action costs
  cumulative_spend_usd: number;        // total across ALL iterations
}
```

## Failure Modes

| Failure | Detection | Response |
|---------|-----------|----------|
| API rate limit hit | HTTP 429 | Exponential backoff with jitter (max 3 retries). Log the delay. If limit persists >1 hour, mark step as `blocked` and alert human |
| API authentication failure | HTTP 401/403 | Do NOT retry. Mark step as `credential_error`. Alert human to re-authenticate. |
| External service down | HTTP 5xx or timeout >30s | Retry 3x with backoff. If still down, mark as `service_unavailable`, skip to next step if possible, alert human. |
| Budget authorization denied | Budget Controller rejects | Log denial. Mark step as `budget_blocked`. Present alternatives to human. |
| Partial execution failure | Step started but failed mid-way (e.g., 200/500 emails sent) | Log partial completion. Do NOT retry completed portion. Resume from failure point. Alert human. |
| Anti-spam/ToS violation | Bounce rate >10%, account warning, platform notification | **Immediately halt** all outbound on that channel. Alert human. Do not resume without approval. |

## Security Constraints

- **Credentials:** Access to vault is scoped — only gets credentials for services needed by current playbook steps
- **PII:** Can access PII columns only with Tier 2 human approval. PII is stripped before sending to LLM APIs.
- **Logging:** Execution logs redact PII — use anonymized identifiers ("Lead #47" not "john@company.com")

## State Transition

- **Enters from:** `04-SYNTHESIZE` (after human approves playbook)
- **Exits to:** `06-MONITOR` (when all MVT steps complete and execution log is non-empty)
- **Exits to:** `ERRORED` (on critical unrecoverable failure or budget exceeded)

## Tech Stack

- Webflow API (landing pages)
- Instantly (cold email sending)
- Supabase custom tables (CRM / lead tracking)
- Stripe API (payment collection)
- Meta / Google Ads API (paid traffic)
- HashiCorp Vault (credential access)
