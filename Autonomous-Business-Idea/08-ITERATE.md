# Stage 8: ITERATE — Orchestration & Loop Control

## Purpose

Manage the transition from diagnosis back into the loop. This is NOT an LLM agent — it is the **deterministic orchestrator** that decides what happens next based on the Diagnosis Report and enforces all safety constraints.

## Inputs

- The Diagnosis Report (from Stage 7)
- Current idea state (iteration count, cumulative spend, elapsed time)
- Human decisions at approval gates

## Iteration Decision Tree

```
Diagnosis Report received
  │
  ├─ classification: "working"
  │   └─► Present to human → SUCCEEDED (if confirmed)
  │
  ├─ classification: "insufficient_data"
  │   └─► Extend observation → return to Stage 6 (MONITOR)
  │
  ├─ abandon_criteria_triggered: not null
  │   └─► Present Final Diagnosis to human
  │       ├─► Human confirms abandon → ABANDONED
  │       └─► Human extends (new thresholds required) → continue
  │
  ├─ recommendation: "tweak" or "pivot"
  │   └─► Present Change Request to human for approval
  │       ├─► Human approves → send Change Request to Stage 4 (SYNTHESIZE)
  │       ├─► Human modifies → send modified Change Request to Stage 4
  │       └─► Human rejects → present alternatives or abandon
  │
  └─ recommendation: "research"
      └─► Send Gap Addendum to Stage 2 (ANALYZE)
          └─► flows through Stage 3 (RESEARCH) → Stage 4 (SYNTHESIZE)
```

## Loop Constraints Enforced by Orchestrator

| Constraint | Rule | Enforcement |
|------------|------|-------------|
| **Iteration cap** | Max 5 cycles per idea (default) | Orchestrator counts iterations; blocks entry to Stage 5 beyond limit |
| **Budget cap** | Per-idea budget set at ingestion | Budget Controller checks before every paid action in Stage 5 |
| **Time budget** | Wall-clock deadline set at ingestion | Orchestrator checks continuously; forces final diagnosis if deadline passed |
| **Single-variable discipline** | Max 1 major change per iteration | Stage 7 enforces in Change Request; orchestrator validates |
| **Observation minimums** | Per-channel minimum windows | Orchestrator blocks Stage 7 entry until minimums met |
| **Circuit breaker** | Declining trend for 3+ iterations | Stage 7 triggers; orchestrator halts loop |

## State Machine

The orchestrator is a deterministic state machine — NOT an LLM. Implemented as a LangGraph `StateGraph`.

```
                    ┌──────────────────────────────────────────────┐
                    │                                              │
                    ▼                                              │
              ┌──────────┐                                        │
         ┌───►│ INGESTED │                                        │
         │    └────┬─────┘                                        │
         │         │ success                                      │
         │         ▼                                              │
         │    ┌──────────┐                                        │
         │    │ ANALYZED │                                        │
         │    └────┬─────┘                                        │
         │         │ success                                      │
         │         ▼                                              │
         │    ┌────────────┐                                      │
         │    │ RESEARCHED │◄─── (Gap Addendum from Stage 7) ─────┤
         │    └────┬───────┘                                      │
         │         │ success                                      │
         │         ▼                                              │
         │    ┌──────────────┐                                    │
         │    │ SYNTHESIZED  │◄─── (Change Request from Stage 7) ─┤
         │    └────┬─────────┘                                    │
         │         │ human approves playbook                      │
         │         ▼                                              │
         │    ┌───────────┐                                       │
         │    │ EXECUTING │                                       │
         │    └────┬──────┘                                       │
         │         │ execution complete                           │
         │         ▼                                              │
         │    ┌────────────┐                                      │
         │    │ MONITORING │                                      │
         │    └────┬───────┘                                      │
         │         │ observation window met                       │
         │         ▼                                              │
         │    ┌───────────┐    abandon criteria    ┌───────────┐  │
         │    │ DIAGNOSED │──────────────────────►│ ABANDONED  │  │
         │    └────┬──────┘    met + confirmed     └───────────┘  │
         │         │                                              │
         │         │ tweak/pivot                   ┌───────────┐  │
         │         │ + human approves ─────────────│ SUCCEEDED │  │
         │         │ continuation                  └───────────┘  │
         │         │                                              │
         │         └──────────────────────────────────────────────┘
         │
         │    ┌───────────┐
         └────│  ERRORED  │  (any state can transition here)
              └───────────┘
```

## State Transition Rules

| From | To | Trigger | Guard Conditions |
|------|----|---------|-----------------|
| — | INGESTED | New YouTube URL submitted | URL is valid, not a duplicate |
| INGESTED | ANALYZED | Agent 1 completes | Idea Model passes validation |
| INGESTED | ERRORED | Agent 1 fails | Transcript unavailable after all fallbacks |
| ANALYZED | RESEARCHED | Agent 3 completes | At least 1 gap researched |
| RESEARCHED | SYNTHESIZED | Agent 4 completes | Playbook valid, MVT defined, budget set |
| SYNTHESIZED | EXECUTING | Human approves playbook | Budget authorized, credentials available |
| EXECUTING | MONITORING | All MVT steps complete | Execution log non-empty |
| EXECUTING | ERRORED | Critical failure | Unrecoverable error or budget exceeded |
| MONITORING | DIAGNOSED | Observation window met | Performance Report generated |
| DIAGNOSED | SYNTHESIZED | Tweak/pivot approved | No abandon criteria triggered |
| DIAGNOSED | RESEARCHED | Research recommendation | Gap Addendum produced |
| DIAGNOSED | ABANDONED | Abandon criteria triggered | Human confirms |
| DIAGNOSED | SUCCEEDED | Working classification | Human confirms |
| ANY | ERRORED | Unhandled exception | Error logged with full state snapshot |

## Error Recovery

| Error Type | Recovery Strategy |
|------------|-------------------|
| **Transient API failure** | Retry with exponential backoff (max 3). If all fail, offer human: retry, skip, or abort. |
| **Credential failure** | Halt. Notify human. Provide re-auth instructions. Resume from exact failed step after re-auth. |
| **Invalid agent output** | Retry agent once with error context. If still invalid, ERRORED + notify human. |
| **Budget exceeded** | Immediately halt. No further API calls. Present spend summary to human. |
| **Stuck state** (no progress for 1 hour) | Orchestrator detects via heartbeat. Kills stuck agent. ERRORED with state snapshot. |
| **Partial execution** | Never re-execute completed steps. Resume from first incomplete step. |

## Concurrency (Multiple Ideas)

Each idea has its own independent state machine instance.

**Shared resources:**
- Global budget pool (total spend tracked across all ideas)
- API rate limit budgets (shared ceiling per external service)
- Human attention (approval requests are queued, not concurrent)

**NOT shared:**
- State — one idea's failure cannot corrupt another
- Data — no cross-contamination between idea artifacts
- Iteration counters

**Maximum concurrent ideas:** configurable, default 3.

## Human Approval Gate Protocol

Every gate blocks execution until human responds. **Timeout: 72 hours → auto-pause (NOT auto-approve).**

Every approval request includes:
1. **What** — exact action, in plain language
2. **Why** — which playbook step and idea
3. **Cost** — estimated dollar cost
4. **Risk** — what could go wrong
5. **Reversibility** — can this be undone?
6. **Context** — cumulative spend, iteration number, overall status

## Audit Trail

The orchestrator maintains an immutable audit log of:
- Every state transition (from, to, trigger, timestamp)
- Every human decision (approve/deny, what was presented, response time)
- Every budget authorization (requested, authorized/denied, actual spend)
- Every error and recovery action
- Full state snapshots at each transition (for debugging and replay)
