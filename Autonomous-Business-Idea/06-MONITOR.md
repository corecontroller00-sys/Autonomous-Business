# Stage 6: MONITOR — Monitoring Agent

## Purpose

Track what happened after execution and collect signal on whether the idea is working.

## Inputs

- The Execution Log (from Stage 5)
- Access to analytics platforms, email metrics, ad dashboards, etc.
- Defined success criteria from the playbook

## Responsibilities

- Collect **quantitative metrics:** open rates, click rates, reply rates, conversion rates, traffic, revenue, signups
- Collect **qualitative signals:** what do replies say? What objections come up? Where do people drop off?
- Collect **slow-burn indicators:** metrics that may not show results in the short observation window but indicate directional progress
- Detect **absence of signal** — "we sent 500 emails and got 0 replies" is a strong signal, not a lack of data
- Compare actual performance against the playbook's predicted/expected outcomes
- Track metrics over time to detect trends (improving, declining, flat)
- Alert when a meaningful threshold is crossed (positive or negative)

## Slow-Burn Indicator Tracking

Not all business outcomes produce clean metrics in a short window. These are tracked alongside quantitative metrics:

| Indicator | What to Measure | How to Interpret |
|-----------|----------------|-----------------|
| **Content compounding** | Growth rate of organic impressions/followers over 2+ cycles | Upward slope = working even if absolute numbers are low |
| **Relationship warmth** | Reply sentiment (positive/neutral/negative), conversation depth | Warm leads that haven't converted yet are not failures |
| **Brand search volume** | Direct/branded search traffic, unprompted mentions | People searching for you by name = strong demand signal |
| **Network effects** | Referral rate, share rate, forwarded emails | Growth that doesn't come from your direct efforts |
| **Objection evolution** | Are objections shifting from "what is this?" to "how much?" | Objection type tells you where in the funnel trust exists |

## Minimum Observation Windows

Do NOT draw conclusions before these minimums are met:

| Channel | Minimum Window | Why |
|---------|---------------|-----|
| Cold email | 72 hours after last send | Reply patterns cluster in first 48h but trickle for days |
| Landing page + paid ads | 7 days or 500 visitors (whichever first) | Need statistical significance |
| Organic content | 14 days minimum | Algorithmic distribution is delayed |
| Outbound DMs | 5 days | Response patterns vary by platform |

## Data Sufficiency Classification

| Classification | Definition | Action |
|----------------|------------|--------|
| **Not enough data** | Sample size below minimum threshold AND no strong negative signals | Extend observation window |
| **Not working** | Sample size above minimum threshold AND metrics below failure threshold | Pass to Stage 7 for diagnosis |
| **Ambiguous** | Sample size above minimum BUT metrics between success and failure thresholds | Extend observation or run another micro-test |
| **Working** | Metrics meet or exceed success threshold | Pass to Stage 7 for confirmation |

## Output

A **Performance Report** — structured data on what happened, compared to what was expected.

### Performance Report Schema

```typescript
interface PerformanceReport {
  id: string;                          // UUID
  execution_log_id: string;           // FK → ExecutionLog.id
  observation_window: {
    start: string;                     // ISO 8601
    end: string;                       // ISO 8601
    sufficient: boolean;               // was the minimum window met?
  };
  quantitative_metrics: Record<string, {
    metric_name: string;
    value: number;
    expected_value: number | null;
    unit: string;                      // "percent" | "count" | "usd" | "ratio"
    sample_size: number;
    statistically_significant: boolean;
  }>;
  qualitative_signals: Array<{
    source: string;                    // "email_reply" | "comment" | "dm" | "survey"
    content: string;                   // actual text (PII redacted)
    sentiment: "positive" | "neutral" | "negative";
    objection_type: string | null;
  }>;
  slow_burn_indicators: Record<string, {
    indicator_name: string;
    current_value: number;
    previous_value: number | null;     // from prior iteration
    trend: "up" | "flat" | "down" | "insufficient_data";
  }>;
  anomalies: Array<{
    description: string;
    possible_causes: string[];
  }>;
  data_completeness: "full" | "partial" | "minimal";
}
```

## Failure Modes

| Failure | Detection | Response |
|---------|-----------|----------|
| Analytics platform inaccessible | API errors or missing data | Log the gap. Use whatever data is available. Flag report as `incomplete_data` |
| Metrics are contradictory | High clicks but zero conversions; high opens but zero clicks | Flag as `anomaly` for Stage 7 investigation — may be tracking bug vs. real behavior |
| Observation window too short | Report requested before minimum window | Return `insufficient_data` classification with estimated time to meaningful signal |

## State Transition

- **Enters from:** `05-EXECUTE` (when MVT steps complete)
- **Exits to:** `07-DIAGNOSE` (when observation window is met and Performance Report is generated)

## Tech Stack

- PostHog (web analytics, event tracking)
- Instantly dashboard API (email metrics)
- Stripe API (revenue tracking)
- Meta / Google Ads API (ad performance)
- Custom webhook listeners (inbound signals)
