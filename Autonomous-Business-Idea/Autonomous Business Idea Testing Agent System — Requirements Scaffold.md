# Autonomous Business Idea Testing Agent System — Requirements Scaffold

## 1. System Vision

A multi-agent system that takes a raw business idea (typically from a YouTube video), identifies what's missing or incomplete, autonomously researches to fill those gaps, builds and executes a testable version of the idea, monitors the outcome, and iterates — mimicking how a resourceful human entrepreneur would learn, test, and adapt.

The system operates under three non-negotiable constraints:

1. **Safety first** — no autonomous action that spends money, contacts real people, publishes content, stores personal data, or creates irreversible external state without explicit human approval.
2. **Auditability** — every decision, every dollar, every external API call is logged with full lineage back to the idea that triggered it.
3. **Time-awareness** — business ideas have market windows; the system treats speed-to-signal as a first-class optimization target alongside cost and quality.

---

## 2. Core Loop

The entire system follows a single repeating cycle:

```
INGEST → ANALYZE → RESEARCH → SYNTHESIZE → EXECUTE → MONITOR → DIAGNOSE → ITERATE
   ↑                                                                           |
   └───────────────────────────────────────────────────────────────────────────┘
```

Each pass through the loop should produce a more refined, more complete, and better-performing version of the idea.

### Loop Constraints

- **Circuit breaker:** The loop halts automatically when pre-committed abandon criteria are met (see Section 3, Agent 7). The system does not run indefinitely.
- **Single-variable discipline:** Each iteration changes exactly one major variable. Multiple simultaneous changes are prohibited because they confound diagnosis.
- **Time budget:** Each idea has a wall-clock deadline set before the first cycle begins. If the deadline passes before a success threshold is met, the system forces a final diagnosis and presents the human with an abandon/extend decision.
- **Iteration cap:** Maximum 5 full cycles per idea by default. Extending requires explicit human approval with justification review.

### Temporal Awareness

The system tracks:
- **Market window** — is this idea time-sensitive? (seasonal, trending, competitor-driven)
- **Elapsed time** — wall-clock time since idea ingestion
- **Cycle velocity** — average time per iteration, used to estimate remaining cycles within the time budget
- **Staleness** — research and playbook data older than the configured threshold (default: 30 days) are flagged for refresh

---

## 3. Agent Breakdown

### Agent Ownership Rules

Each data artifact has exactly one **owning agent** responsible for creating and updating it:

| Artifact | Owner | Can Request Updates From |
|----------|-------|--------------------------|
| Idea Model | Agent 1 (Ingestion) | — |
| Gap Report | Agent 2 (Gap Analysis) | Agent 7 (new gaps from diagnosis) |
| Research Dossier | Agent 3 (Research) | — |
| Execution Playbook | Agent 4 (Synthesis) | Agent 7 (change recommendations) |
| Execution Log | Agent 5 (Execution) | — |
| Performance Report | Agent 6 (Monitoring) | — |
| Diagnosis Report | Agent 7 (Diagnosis) | — |

When Agent 7 recommends changes, it produces a **Change Request** that Agent 4 incorporates into the next playbook version. Agent 7 never directly modifies the playbook.

When Agent 7 discovers new gaps, it produces a **Gap Addendum** that Agent 2 merges into the Gap Report. Agent 7 never directly modifies the Gap Report.

---

### Agent 1: Idea Ingestion Agent
**Purpose:** Turn a raw YouTube video into a structured, machine-readable business idea model.

**Inputs:**
- YouTube URL (or playlist of URLs)
- Optional: user annotations ("I'm most interested in the outreach part", "ignore the crypto angle")

**Responsibilities:**
- Extract full transcript (via YouTube API or whisper-based transcription)
- Identify the core business model being proposed
- Classify the business model type (see Section 4, Model Variants) to determine which reference framework variant applies
- Extract claimed steps/process into an ordered list
- Tag each step with a category (e.g., lead generation, fulfillment, pricing, traffic, conversion, retention)
- Extract any specific tools, platforms, or services mentioned
- Extract any claimed metrics or outcomes ("I made $10k/month doing this")
- Flag the creator's assumptions (things stated as fact but not proven for your context)
- Estimate time-sensitivity: is this idea evergreen, trending, or time-boxed?

**Output:** A structured **Idea Model** document — the single source of truth for what the idea *claims* to be.

**Failure Modes:**
| Failure | Detection | Response |
|---------|-----------|----------|
| Transcript unavailable (no captions, API down) | Empty/error response from transcript API | Fall back to Whisper transcription; if that fails, report to orchestrator as `UNPROCESSABLE` |
| Video is not a business idea (music, vlog, etc.) | Confidence score < 0.3 on business model classification | Return `UNPROCESSABLE` with reason; orchestrator skips to next URL |
| Ambiguous — multiple ideas in one video | Multiple distinct business models detected | Split into separate Idea Models, each processed independently |
| LLM hallucination in extraction | Claimed steps not grounded in transcript text | Every extracted step must include a transcript excerpt citation (timestamp + quote). Steps without citations are flagged `low_confidence` |

**Key Design Decisions:**
- What schema do you use for the Idea Model? This is the most important data structure in the whole system. It needs to be rich enough to capture nuance but structured enough for agents to reason over. (See Section 6 for the full typed schema.)
- Do you support multiple input formats beyond YouTube (blog posts, podcasts, PDFs)?

---

### Agent 2: Gap Analysis Agent
**Purpose:** Compare the Idea Model against the appropriate business process reference framework variant and identify everything that's missing, vague, or unproven.

**Inputs:**
- The structured Idea Model from Agent 1
- The **Business Process Reference Framework** (see Section 4), using the variant that matches the Idea Model's `business_model_type`
- Optional: Gap Addendum from Agent 7 (on subsequent iterations)

**Responsibilities:**
- Select the correct framework variant based on `business_model_type` (see Section 4)
- Map each step in the Idea Model to the reference framework
- Identify **missing stages** — entire phases the creator never mentioned (e.g., they explain how to get clients but never mention onboarding or delivery)
- Identify **shallow stages** — steps mentioned but lacking actionable detail ("just run Facebook ads" with no targeting, budget, or creative strategy)
- Identify **assumption risks** — places where the creator's context doesn't match yours (they have 100k followers; you have 200)
- Identify **dependency gaps** — steps that require prerequisites the creator never addressed (e.g., "send cold emails" but no mention of how to build a list)
- Score each gap by **severity** and **researchability** using the scoring rubrics defined below
- On subsequent iterations, merge any Gap Addendum from Agent 7 into the existing Gap Report

**Gap Severity Scoring Rubric:**

| Score | Level | Definition | Example |
|-------|-------|------------|---------|
| 5 | **Blocking** | Cannot proceed to any execution without resolving | No defined offer — nothing to sell |
| 4 | **Critical** | Can start but will fail at this step | No lead source — outreach has no targets |
| 3 | **Degrading** | Execution possible but significantly impaired | No follow-up sequence — losing 80%+ of warm leads |
| 2 | **Suboptimal** | Reduces quality but doesn't block | Generic copy instead of targeted messaging |
| 1 | **Cosmetic** | Nice to have, minimal impact | No brand guidelines for landing page |

**Gap Researchability Scoring:**

| Level | Definition | Action |
|-------|------------|--------|
| **High** | Specific, well-documented topic; likely addressed in existing content | Agent 3 searches with high confidence |
| **Medium** | Addressable but may require combining multiple sources | Agent 3 searches; accept partial coverage |
| **Low** | Niche or context-dependent; unlikely to find good matches | Agent 3 attempts one round; likely flags as `requires_experimentation` |
| **Experiment-only** | Cannot be resolved through research; must be learned by doing | Skip Agent 3; mark for A/B testing in execution |

**Output:** A **Gap Report** — a prioritized list of everything the idea is missing, ranked by severity (blocking gaps first).

**Failure Modes:**
| Failure | Detection | Response |
|---------|-----------|----------|
| No gaps found | Gap count = 0 | Suspicious — re-analyze with higher skepticism. If still 0, flag for human review |
| Framework variant mismatch | Gap Analysis agent detects the business model type was misclassified | Return to Agent 1 with reclassification request |
| Circular dependency in gaps | Gap A requires Gap B resolved first, and vice versa | Flag as `dependency_cycle` for human review |

---

### Agent 3: Research Agent
**Purpose:** For each identified gap, find the best available content (starting with YouTube) that fills it.

**Inputs:**
- The Gap Report from Agent 2 (only gaps with status `open` and researchability != `experiment_only`)
- Search constraints (prefer recent content, prefer content from practitioners vs. gurus, etc.)

**Responsibilities:**
- For each gap, generate targeted search queries
- Search YouTube (and optionally blogs, Reddit, forums) for content that addresses the specific gap
- Rank results by relevance, recency, and creator credibility using the **multi-signal credibility model** (below)
- Extract the relevant transcript segment — not the whole video, just the part that addresses the gap
- Evaluate whether the found content actually closes the gap or just partially addresses it
- If a gap can't be closed through research, flag it as **"requires experimentation"** — something the system will have to learn by doing
- **Time-box:** Maximum 30 minutes of search time per gap. If not resolved, move on.

**Multi-Signal Credibility Model:**

Do NOT rely on any single signal. Score each source on all dimensions and weight the composite:

| Signal | Weight | What to measure | Why it matters |
|--------|--------|----------------|----------------|
| **Verifiable outcomes** | 0.30 | Does the creator show receipts, dashboards, client results with specific numbers? Are the numbers internally consistent? | "I made $10k" means nothing. A Stripe dashboard screenshot with timestamps is evidence. |
| **Practitioner indicators** | 0.25 | Does the creator describe failure modes, edge cases, and non-obvious details that only someone who's done this would know? | Gurus repeat theory. Practitioners describe the messy reality. |
| **Cross-source corroboration** | 0.20 | Do 2+ independent sources describe the same approach/outcome? | One source could be lying. Three saying the same thing reduces that risk. |
| **Recency** | 0.15 | Published within the last 12 months? Do the tools/platforms mentioned still exist and work the same way? | Business tactics decay fast. 2-year-old SEO advice is often wrong. |
| **Engagement quality** | 0.10 | Do comments include "I tried this and it worked" or "this is BS"? Ratio of substantive comments to generic praise? | Comments are a weak signal but can surface red flags. |

**Conflict Resolution:** When sources contradict each other (e.g., "cold email works" vs. "cold email is dead"), do NOT pick a winner. Instead:
1. Record both positions with their credibility scores
2. Note the specific context each source operates in (B2B vs B2C, industry, geography, scale)
3. Flag the conflict for Agent 4 to handle as an A/B test variable in the playbook

**Output:** A **Research Dossier** — for each gap, the best available knowledge organized by source, with a composite credibility score on how well the gap is now covered.

**Failure Modes:**
| Failure | Detection | Response |
|---------|-----------|----------|
| YouTube API rate limit or downtime | HTTP 429 or 5xx responses | Exponential backoff (3 retries); fall back to web search; if all fail, mark gap as `research_deferred` and continue |
| All sources are low credibility | No source scores above 0.4 composite | Flag gap as `low_confidence_research` — playbook should treat this step as high-risk with fallback |
| Research takes too long | Time-box exceeded | Accept best results so far, mark as `partially_researched` |

**Key Design Decisions:**
- Maximum 5 sources per gap before moving on (diminishing returns are real)
- Always cross-reference — minimum 2 sources required to score a gap as `fully_researched`
- Expand beyond YouTube: Reddit, indie hacker forums, blog posts are searched for every gap

---

### Agent 4: Knowledge Synthesis Agent
**Purpose:** Merge the original Idea Model with all research findings into a single, complete, executable playbook. **This agent owns the Execution Playbook** — it creates new versions and incorporates change requests from Agent 7.

**Inputs:**
- The original Idea Model
- The Gap Report
- The Research Dossier
- On iterations 2+: Change Requests from Agent 7's Diagnosis Report

**Responsibilities:**
- Integrate research findings into the appropriate stages of the Idea Model
- Resolve conflicts between sources (flag unresolvable conflicts for A/B testing during execution)
- Incorporate Change Requests from Agent 7 on subsequent iterations, creating a new version of the playbook
- Produce an ordered, step-by-step **Execution Playbook** with:
  - Clear actions (not vague advice)
  - Required tools/platforms for each step
  - Expected inputs and outputs for each step
  - Success criteria for each step (how do you know this step worked?)
  - Estimated time and cost per step
  - Fallback options if a step fails
- Extract the **Minimum Viable Test** using the MVT framework (below)
- Flag remaining unknowns that can only be resolved through execution
- On each new version: produce a human-readable **Playbook Diff** summarizing what changed and why

**Minimum Viable Test (MVT) Framework:**

The MVT is the cheapest, fastest test that produces signal on the idea's core assumption. It is NOT the full idea — it is the smallest experiment that answers: "Is there demand for this?"

**Step 1: Identify the core assumption.** Every business idea rests on one primary bet:
- "People will pay $X for Y" (demand assumption)
- "I can acquire customers through channel Z" (distribution assumption)
- "I can deliver this at cost C" (fulfillment assumption)

The MVT tests the demand assumption first, unless the idea's primary risk is elsewhere.

**Step 2: Select the MVT type using the decision matrix:**

| Signal Needed | Budget < $50 | Budget $50–$200 | Budget $200+ |
|--------------|--------------|-----------------|--------------|
| "Will people click?" | Social media post with link to placeholder | Landing page + organic traffic | Landing page + paid ads ($5/day) |
| "Will people sign up?" | Google Form + direct outreach to 20 people | Landing page with email capture + 100 targeted DMs | Landing page + paid traffic + email sequence |
| "Will people pay?" | Pre-sale page + manual outreach to 50 people | Stripe checkout page + cold email to 200 targets | Full funnel: ads → landing page → checkout |
| "Will people respond?" | 50 cold emails with manual tracking | 200 cold emails via sending tool | 500+ cold emails with A/B subject lines |

**Step 3: Define exit criteria before execution:**
- **Success threshold:** e.g., "5 signups from 100 landing page visitors" (5% conversion)
- **Failure threshold:** e.g., "0 signups from 200 visitors"
- **Ambiguous zone:** Between success and failure — triggers a second MVT round with a different angle, not a full iteration

**Step 4: Calculate the MVT score:**
```
MVT_score = signal_value / (dollar_cost + (hours_required × $25))
```
Choose the test design with the highest MVT score — maximum signal per dollar and hour invested.

**Output:** An **Execution Playbook** (versioned) — the complete plan the system will attempt to run.

**Failure Modes:**
| Failure | Detection | Response |
|---------|-----------|----------|
| Conflicting change requests | Agent 7 recommends changes that contradict each other across iterations | Present conflicts to human for resolution; do not guess |
| No viable MVT under budget | All MVT options exceed the budget cap | Report to orchestrator; human must increase budget or abandon |
| Research gaps make playbook speculative | >30% of playbook steps are sourced from `low_confidence_research` | Flag playbook as `high_risk`; require human review before execution |

---

### Agent 5: Execution Agent
**Purpose:** Actually carry out the steps in the playbook, starting with the minimum viable test.

**Inputs:**
- The Execution Playbook
- Access to execution tools (see Section 5)
- Budget authorization from the Budget Controller (see Section 9)

**Responsibilities:**
- Execute steps in order, starting with the MVT
- For each step, determine if it can be automated or requires human-in-the-loop
- Create real artifacts: landing pages, email sequences, ad copy, outreach messages, lead lists, content drafts, etc.
- Track every action taken with timestamps and parameters (for later diagnosis)
- Pause and request human input when it encounters something it can't automate (e.g., "I need you to connect your Stripe account")
- **Before every action that costs money or creates external state**, submit a Budget Authorization Request (see Section 9)
- **Before every action that handles PII**, verify compliance with data handling rules (see Section 10)
- Handle rate limits and platform ToS by respecting configured rate ceilings per API (see Failure Modes)

**Output:** An **Execution Log** — a timestamped record of every action taken, every artifact created, and every external interaction initiated.

**Automation Tiers:**
| Tier | Description | Examples | Approval Required |
|------|-------------|---------|-------------------|
| Fully Automated | Agent does it end-to-end | Writing copy, building landing pages via API, generating lead lists from public data | No (pre-approved actions only) |
| Semi-Automated | Agent prepares, human approves | Sending emails, running ads, publishing content, any action involving money | Yes — human reviews and clicks "approve" |
| Manual with Guidance | Agent tells you exactly what to do | Phone calls, in-person meetings, platform-specific actions with no API | Yes — human executes with agent instructions |

**Failure Modes:**
| Failure | Detection | Response |
|---------|-----------|----------|
| API rate limit hit | HTTP 429 response | Exponential backoff with jitter (max 3 retries). Log the delay. If limit persists >1 hour, mark step as `blocked` and alert human |
| API authentication failure | HTTP 401/403 response | Do NOT retry. Mark step as `credential_error`. Alert human to re-authenticate. |
| External service down | HTTP 5xx or timeout after 30 seconds | Retry 3 times with backoff. If still down, mark step as `service_unavailable`, skip to next step if possible, alert human. |
| Budget authorization denied | Budget Controller rejects the request | Log the denial. Mark step as `budget_blocked`. Present alternatives to human (cheaper approach, skip step, increase budget). |
| Partial execution failure | Step started but failed mid-way (e.g., 200 of 500 emails sent) | Log partial completion. Do NOT retry the already-completed portion. Resume from the failure point. Alert human with status. |
| Anti-spam/ToS violation detected | Bounce rate > 10%, account warning, or platform notification | **Immediately halt** all outbound on that channel. Alert human. Do not resume without human approval. |

---

### Agent 6: Monitoring Agent
**Purpose:** Track what happened after execution and collect signal on whether the idea is working.

**Inputs:**
- The Execution Log
- Access to analytics platforms, email metrics, ad dashboards, etc.
- Defined success criteria from the playbook

**Responsibilities:**
- Collect **quantitative metrics:** open rates, click rates, reply rates, conversion rates, traffic, revenue, signups, etc.
- Collect **qualitative signals:** what do replies say? What objections come up? Where do people drop off?
- Collect **slow-burn indicators:** metrics that may not show results in the short observation window but indicate directional progress (see below)
- Detect **absence of signal** — "we sent 500 emails and got 0 replies" is a strong signal, not a lack of data
- Compare actual performance against the playbook's predicted/expected outcomes
- Track metrics over time to detect trends (improving, declining, flat)
- Alert when a meaningful threshold is crossed (positive or negative)

**Slow-Burn Indicator Tracking:**

Not all business outcomes produce clean metrics in a short window. The Monitoring Agent explicitly tracks these alongside quantitative metrics:

| Indicator | What to measure | How to interpret |
|-----------|----------------|-----------------|
| **Content compounding** | Growth rate of organic impressions/followers over 2+ cycles | Upward slope = working even if absolute numbers are low |
| **Relationship warmth** | Reply sentiment (positive/neutral/negative), conversation depth | Warm leads that haven't converted yet are not failures |
| **Brand search volume** | Direct/branded search traffic, unprompted mentions | People searching for you by name = strong demand signal |
| **Network effects** | Referral rate, share rate, forwarded emails | Growth that doesn't come from your direct efforts |
| **Objection evolution** | Are objections shifting from "what is this?" to "how much?" | Objection type tells you where in the funnel trust exists |

**Minimum Observation Windows:**

| Channel | Minimum window | Why |
|---------|---------------|-----|
| Cold email | 72 hours after last send | Reply patterns cluster in first 48h but trickle for days |
| Landing page + paid ads | 7 days or 500 visitors, whichever comes first | Need statistical significance |
| Organic content | 14 days minimum | Algorithmic distribution is delayed |
| Outbound DMs | 5 days | Response patterns vary by platform |

**Distinguishing "not enough data" from "not working":**
- **Not enough data:** Sample size below minimum threshold AND no strong negative signals (e.g., 20 emails sent, 0 replies — too small to conclude)
- **Not working:** Sample size above minimum threshold AND metrics below failure threshold (e.g., 500 emails sent, 0 replies — this is a signal)
- **Ambiguous:** Sample size above minimum BUT metrics between success and failure thresholds — extend observation or run another micro-test

**Output:** A **Performance Report** — structured data on what happened, compared to what was expected, including both quantitative metrics and qualitative/slow-burn indicators.

**Failure Modes:**
| Failure | Detection | Response |
|---------|-----------|----------|
| Analytics platform inaccessible | API errors or missing data | Log the gap. Use whatever data is available. Flag report as `incomplete_data` |
| Metrics are contradictory | High clicks but zero conversions; high opens but zero clicks | Flag as `anomaly` for Agent 7 investigation — may indicate tracking bug vs. real user behavior |
| Observation window too short | Human or orchestrator requests report before minimum window | Return `insufficient_data` classification with estimated time to meaningful signal |

---

### Agent 7: Diagnosis Agent
**Purpose:** Figure out *why* results are what they are, determine what to change, and decide whether to continue or stop. **This agent produces Change Requests and Gap Addendums but does NOT directly modify any other agent's artifacts.**

**Inputs:**
- The Performance Report
- The Execution Playbook (what was supposed to happen)
- The Execution Log (what actually happened)
- Historical data from all previous iterations (for trend detection and regression detection)

**Responsibilities:**
- Classify the outcome: **working**, **partially working**, **not working**, **insufficient data**
- For underperforming steps, hypothesize root causes:
  - Wrong audience?
  - Wrong message/offer?
  - Wrong channel?
  - Right idea, bad execution?
  - Timing issue?
  - The idea itself is flawed?
- Prioritize hypotheses by testability (which can we test cheaply and quickly?)
- Generate specific adjustment recommendations as a **Change Request** (sent to Agent 4)
- If new gaps are discovered, produce a **Gap Addendum** (sent to Agent 2)
- **Detect regression:** Compare current iteration performance against ALL previous iterations, not just the most recent. If the current iteration performs worse than iteration N-2 or earlier, flag as `regression_detected`.
- Decide whether the next cycle should:
  - **Tweak** — small changes to the current approach (new subject line, different CTA)
  - **Pivot** — change a major component (different audience, different offer)
  - **Research** — go back to Agent 3 because we've discovered a new gap
  - **Abandon** — the idea has met the pre-committed abandon criteria (see below)

**Pre-Committed Abandon Criteria:**

These are set BEFORE the first iteration begins. They cannot be modified mid-experiment without explicit human approval and documented justification. This prevents sunk-cost rationalization.

| Criterion | Threshold | When to evaluate |
|-----------|-----------|-----------------|
| **Maximum iterations** | 5 full cycles | After each cycle |
| **Maximum total spend** | Defined per-idea budget cap (set at ingestion) | After each execution |
| **Maximum wall-clock time** | Defined per-idea time budget (set at ingestion) | Continuously |
| **Zero signal after MVT** | 0 positive responses after MVT with adequate sample size | After first cycle |
| **Declining trend** | Performance metrics decrease for 3 consecutive iterations | After iteration 3+ |
| **Core assumption falsified** | MVT success threshold missed by >3x (e.g., expected 5% conversion, got <1.5%) | After MVT evaluation |

When ANY abandon criterion is met:
1. System halts the iteration loop
2. Diagnosis Agent produces a **Final Diagnosis Report** with full retrospective
3. Human is presented with: the diagnosis, the total spend, the key learnings, and a binary choice: **abandon** or **extend** (with required justification and new thresholds)

**Output:** A **Diagnosis Report** with ranked recommendations, Change Requests for Agent 4, and optional Gap Addendums for Agent 2.

**Failure Modes:**
| Failure | Detection | Response |
|---------|-----------|----------|
| Insufficient data for diagnosis | Performance Report classified as `insufficient_data` | Return `extend_observation` recommendation; do NOT recommend changes based on noise |
| Oscillation detected | System alternated between two approaches for 3+ iterations without improvement | Flag as `oscillation` — requires human decision on which path to commit to |
| Too many simultaneous changes recommended | >3 changes in a single Change Request | Violates single-variable discipline. Force-rank changes and include only the top one. Present the rest as "queued for future iterations" |

---

## 4. Business Process Reference Framework

This is the backbone the Gap Analysis Agent uses. However, NOT every business model maps to the same framework. The Gap Analysis Agent selects the appropriate variant based on the `business_model_type` classified by Agent 1.

### Model Variant Selection

| Business Model Type | Framework Variant | Key Differences from Default |
|---------------------|-------------------|------------------------------|
| **Service business** (agency, consulting, freelancing) | Default (below) | All 8 stages apply directly |
| **E-commerce / physical product** | Default + Supply Chain stage | Add inventory, shipping, returns; de-emphasize outbound |
| **Content / creator business** | Content Variant | Replace "Traffic" with "Audience Building"; add "Monetization Diversity"; Retention = community, not transactions |
| **Marketplace / platform** | Platform Variant | Two-sided: supply + demand acquisition; "Chicken-and-egg" stage replaces standard Traffic; network effects are primary growth |
| **SaaS / digital product** | SaaS Variant | Add "Onboarding & Activation", "Churn Analysis"; Retention is the dominant stage; unit economics center on MRR/churn |
| **Community-driven business** | Community Variant | "Community Building" precedes monetization; trust/engagement metrics replace conversion funnels |
| **Open-source / developer tools** | DevTool Variant | Adoption ≠ revenue; add "Developer Experience", "Commercial Conversion"; community is top-of-funnel |

If the idea doesn't fit any variant, use the Default framework but have the LLM flag stages that seem irrelevant to this model, rather than forcing a fit.

### Default Framework — Stage Categories:

1. **Market & Audience**
   - Who specifically is the customer?
   - What is their acute pain point?
   - Where do they already congregate (online and offline)?
   - What are they currently paying for alternatives?
   - Market size and competition intensity

2. **Offer Design**
   - What exactly is being sold or provided?
   - What is the pricing model and specific price point?
   - What is the value proposition in one sentence?
   - What is the unique mechanism or differentiator?
   - What does the deliverable/product actually look like?

3. **Traffic & Attention**
   - How do you get in front of the target audience?
   - Paid vs. organic vs. outbound — which channels specifically?
   - What is the cost per impression/click/lead?
   - What volume is needed to hit revenue targets?
   - What is the content/creative strategy?

4. **Capture & Conversion**
   - How do you turn attention into a lead? (Landing page, opt-in, DM, call?)
   - What is the conversion mechanism? (Sales page, call, demo, trial?)
   - What is the expected conversion rate?
   - What objections need to be handled?
   - What is the follow-up sequence for non-converters?

5. **Delivery & Fulfillment**
   - How is the product/service actually delivered?
   - What is the timeline from purchase to delivery?
   - What tools/systems are needed?
   - What does the customer experience look like step by step?
   - What are the quality control mechanisms?

6. **Operations & Infrastructure**
   - What tools and platforms are needed?
   - What does the tech stack look like?
   - What are the recurring costs?
   - What legal/compliance requirements exist?
   - What are the bottlenecks that limit scale?

7. **Retention & Growth**
   - How do you keep customers?
   - What is the upsell/cross-sell strategy?
   - How do you generate referrals?
   - What is the expected lifetime value?
   - How does the business compound over time?

8. **Economics & Viability**
   - What is the unit economics? (CAC vs. LTV)
   - What is the break-even point?
   - What startup capital is required?
   - What is the time-to-first-revenue?
   - What are the margin expectations?

### Content Variant — Additional/Modified Stages:

Replace "Traffic & Attention" with:
- **Audience Building** — platform selection, content cadence, content pillars, growth loops, discoverability strategy

Replace "Retention & Growth" with:
- **Community & Engagement** — engagement metrics, community platform, member retention, user-generated content
- **Monetization Diversity** — sponsorships, digital products, memberships, services, licensing (most creator businesses need 2+ revenue streams)

### Platform Variant — Additional/Modified Stages:

Replace "Traffic & Attention" with:
- **Supply Acquisition** — how do you get providers/sellers/creators onto the platform?
- **Demand Acquisition** — how do you get buyers/consumers/users onto the platform?
- **Chicken-and-Egg Strategy** — which side do you seed first? How do you create enough value with low liquidity?

Add:
- **Trust & Safety** — dispute resolution, fraud prevention, quality control

### SaaS Variant — Additional Stages:

Add after "Capture & Conversion":
- **Onboarding & Activation** — time-to-value, activation milestones, self-serve vs. guided onboarding

Modify "Retention & Growth" to emphasize:
- **Churn Analysis** — churn rate targets, churn reasons, re-engagement sequences
- **Expansion Revenue** — upsell triggers, usage-based pricing tiers, seat expansion

---

## 5. Required Integrations & Tool Access

### Research Layer
| Tool | Purpose |
|------|---------|
| YouTube Data API | Search videos, get metadata, retrieve transcripts |
| Whisper / Deepgram | Transcription for videos without captions |
| Web search API | Broader research beyond YouTube |
| Reddit API | Community sentiment and real practitioner discussions |

### Execution Layer
| Tool | Purpose |
|------|---------|
| Landing page builder API (Carrd, Webflow, or custom) | Create test pages |
| Email sending service (Instantly, Smartlead, Resend) | Outbound campaigns |
| CRM / lead tracking (Airtable, HubSpot) | Track interactions |
| Ad platform APIs (Meta, Google) | Paid traffic tests |
| Social media APIs | Organic content posting |
| Web scraping tools | Lead list building (public data only — see Section 10) |
| Payment processor (Stripe) | Revenue collection |

### Monitoring Layer
| Tool | Purpose |
|------|---------|
| Analytics (Plausible, PostHog, GA) | Traffic and behavior tracking |
| Email analytics | Open/click/reply rates |
| Ad dashboards | ROAS, CPM, CPC tracking |
| Stripe / payment dashboards | Revenue tracking |
| Custom webhook listeners | Catch inbound signals |

### Security & Compliance Layer
| Tool | Purpose |
|------|---------|
| HashiCorp Vault or AWS Secrets Manager | Credential storage and rotation |
| Audit logging service | Immutable action audit trail |
| PII detection scanner | Flag personal data before storage |

---

## 6. Data Architecture

### Core Data Objects — Typed Schema

All field types, constraints, and validation rules are specified. Fields marked `required` must be present and non-null for the object to be valid.

```typescript
// ─── Enums ───────────────────────────────────────────────────

type BusinessModelType =
  | "service"
  | "ecommerce"
  | "content_creator"
  | "marketplace"
  | "saas"
  | "community"
  | "devtool"
  | "other";

type GapSeverity = 1 | 2 | 3 | 4 | 5;
// 5=blocking, 4=critical, 3=degrading, 2=suboptimal, 1=cosmetic

type GapResearchability = "high" | "medium" | "low" | "experiment_only";

type GapStatus =
  | "open"
  | "researched"
  | "partially_researched"
  | "resolved"
  | "unresolvable"
  | "requires_experimentation";

type AutomationTier = "full" | "semi" | "manual";

type DiagnosisClassification =
  | "working"
  | "partial"
  | "not_working"
  | "insufficient_data";

type DiagnosisRecommendation = "tweak" | "pivot" | "research" | "abandon";

type IdeaState =
  | "ingested"
  | "pending_review"           // automation submissions awaiting human approval post-INGEST
  | "unprocessable"            // source is not a business idea (confidence < 0.3)
  | "analyzed"
  | "researched"
  | "synthesized"
  | "executing"
  | "monitoring"
  | "diagnosed"
  | "abandoned"
  | "succeeded";

type TimeSensitivity = "evergreen" | "trending" | "time_boxed" | "unknown";

// ─── Core Objects ────────────────────────────────────────────

interface IdeaModel {
  id: string;                          // required, UUID
  idea_number: number;                 // which idea within the source (1-indexed)
  total_ideas_in_source: number;       // how many ideas the LLM detected in this source
  source: {                            // required
    url: string;                       // required, valid YouTube URL
    creator: string;                   // required, channel name
    published_date: string | null;     // ISO 8601; null if unknown or unparseable
    ingested_at: string;               // required, ISO 8601, auto-set
  };
  video_id: string | null;             // cross-ref to source_documents; null for non-YouTube sources
  source_type: "youtube_video" | "blog_post" | "reddit_post" | "podcast" | "other"; // required
  business_model_type: BusinessModelType; // required
  classification_confidence: number;   // required, 0.0–1.0; below 0.3 = UNPROCESSABLE
  summary: string;                     // required, max 500 chars
  claimed_process: Array<{             // required, min 1 item
    step_number: number;               // required, sequential starting at 1
    description: string;               // required
    category: string;                  // required, from predefined set
    citation_timestamp_start: string | null; // MM:SS format; null for non-video sources
    citation_timestamp_end: string | null;   // MM:SS format; null for non-video sources
    citation_quote: string;            // required, max 300 chars, exact transcript text
    confidence: number;                // required, 0.0–1.0
  }>;
  claimed_metrics: Array<{            // optional
    metric_name: string;
    value: string;
    citation: string;                  // transcript excerpt
    verified: boolean;                 // default false
  }>;
  tools_mentioned: string[];           // optional, default []
  assumptions: Array<{                 // required, min 0
    statement: string;
    risk_level: "high" | "medium" | "low";
    your_context: string;              // how your situation differs
  }>;
  category_tags: string[];             // optional
  time_sensitivity: TimeSensitivity;   // required
  market_window_deadline: string | null; // ISO 8601 or null if evergreen
}

interface GapReport {
  id: string;                          // required, UUID
  idea_model_id: string;              // required, FK → IdeaModel.id
  created_at: string;                  // required, ISO 8601
  updated_at: string;                  // required, ISO 8601
  framework_variant: string;           // required, which variant was used
  gaps: Array<{                        // required, min 0
    id: string;                        // required, UUID
    stage: string;                     // required, from reference framework
    description: string;               // required, max 500 chars
    severity: GapSeverity;             // required
    researchability: GapResearchability; // required
    status: GapStatus;                 // required, default "open"
    dependencies: string[];            // IDs of gaps that must be resolved first
    added_by: "agent_2" | "agent_7";   // tracks origin
    added_at: string;                  // ISO 8601
  }>;
  completeness_score: number;          // required, 0.0–1.0
}

interface ResearchDossier {
  id: string;                          // required, UUID
  gap_id: string;                      // required, FK → GapReport.gaps[].id
  researched_at: string;               // required, ISO 8601
  time_spent_seconds: number;          // required, for time-box tracking
  sources: Array<{                     // required, min 1
    url: string;                       // required, valid URL
    creator: string;                   // required
    platform: string;                  // "youtube" | "reddit" | "blog" | "forum" | "other"
    relevant_excerpt: string;          // required, max 1000 chars
    credibility_score: number;         // required, 0.0–1.0, composite from multi-signal model
    credibility_breakdown: {           // required, scores per signal
      verifiable_outcomes: number;     // 0.0–1.0
      practitioner_indicators: number;
      cross_source_corroboration: number;
      recency: number;
      engagement_quality: number;
    };
    gap_coverage: "full" | "partial" | "tangential";
  }>;
  conflicts: Array<{                   // sources that contradict each other
    source_a_url: string;
    source_b_url: string;
    description: string;
    resolution: "a_b_test" | "context_dependent" | "unresolved";
  }>;
  synthesis_notes: string;             // required, max 2000 chars
  overall_coverage: "full" | "partial" | "minimal" | "none";
}

interface ExecutionPlaybook {
  id: string;                          // required, UUID
  idea_model_id: string;              // required, FK → IdeaModel.id
  version: number;                     // required, sequential starting at 1
  previous_version_id: string | null;  // FK → ExecutionPlaybook.id or null
  created_at: string;                  // required, ISO 8601
  change_summary: string | null;       // required for version > 1: what changed and why
  steps: Array<{                       // required, min 1
    id: string;                        // required, UUID
    step_number: number;               // required, sequential
    action: string;                    // required, imperative description
    tools_required: string[];          // required, min 0
    automation_tier: AutomationTier;   // required
    success_criteria: string;          // required, measurable
    estimated_cost_usd: number;        // required, ≥ 0
    estimated_hours: number;           // required, > 0
    fallback: string | null;           // what to do if this step fails
    dependencies: string[];            // step IDs that must complete first
    data_handling: "none" | "public_only" | "pii_involved"; // required
  }>;
  minimum_viable_test: {               // required
    core_assumption: string;           // what are we testing?
    test_type: string;                 // from MVT decision matrix
    success_threshold: string;         // measurable
    failure_threshold: string;         // measurable
    ambiguous_zone: string;            // what happens between success and failure
    estimated_cost_usd: number;        // ≥ 0
    estimated_hours: number;           // > 0
    mvt_score: number;                 // signal_value / total_cost
    step_ids: string[];                // which playbook steps comprise the MVT
  };
  budget_cap_usd: number;             // required, > 0
  time_budget_days: number;            // required, > 0
  abandon_criteria: {                  // required, set before first execution
    max_iterations: number;            // default 5
    max_total_spend_usd: number;       // must equal budget_cap_usd
    max_wall_clock_days: number;       // must equal time_budget_days
    zero_signal_after_mvt: boolean;    // default true — abandon if MVT gets 0 signal
    declining_trend_iterations: number; // default 3
    core_assumption_miss_multiplier: number; // default 3 — abandon if miss by >3x
  };
}

interface ExecutionLog {
  id: string;                          // required, UUID
  playbook_id: string;                // required, FK → ExecutionPlaybook.id
  playbook_version: number;            // required, which version was executed
  iteration_number: number;            // required, ≥ 1
  started_at: string;                  // required, ISO 8601
  completed_at: string | null;         // ISO 8601, null if in progress
  actions: Array<{                     // required
    id: string;                        // required, UUID
    step_id: string;                   // required, FK → ExecutionPlaybook.steps[].id
    timestamp: string;                 // required, ISO 8601
    action_taken: string;              // required, description of what was done
    parameters: Record<string, any>;   // tool-specific parameters
    artifacts_created: Array<{
      type: string;                    // "landing_page" | "email_sequence" | "ad_creative" | etc.
      url_or_path: string;
      created_at: string;
    }>;
    result: "success" | "partial" | "failed" | "skipped" | "blocked";
    error_detail: string | null;       // populated on failure
    cost_usd: number;                  // actual cost, ≥ 0
    duration_seconds: number;
    pii_handled: boolean;              // did this action touch PII?
    budget_authorization_id: string | null; // FK to budget auth record
  }>;
  total_spend_usd: number;            // required, sum of all action costs
  cumulative_spend_usd: number;        // required, total across ALL iterations for this idea
}

interface PerformanceReport {
  id: string;                          // required, UUID
  execution_log_id: string;           // required, FK → ExecutionLog.id
  observation_window: {                // required
    start: string;                     // ISO 8601
    end: string;                       // ISO 8601
    sufficient: boolean;               // was the minimum window met?
  };
  quantitative_metrics: Record<string, {
    metric_name: string;
    value: number;
    expected_value: number | null;
    unit: string;                      // "percent" | "count" | "usd" | "ratio"
    sample_size: number;               // how many data points
    statistically_significant: boolean;
  }>;
  qualitative_signals: Array<{
    source: string;                    // "email_reply" | "comment" | "dm" | "survey" | etc.
    content: string;                   // actual text (PII redacted)
    sentiment: "positive" | "neutral" | "negative";
    objection_type: string | null;     // categorized objection if negative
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

interface DiagnosisReport {
  id: string;                          // required, UUID
  performance_report_id: string;      // required, FK → PerformanceReport.id
  iteration_number: number;            // required
  classification: DiagnosisClassification; // required
  regression_detected: boolean;        // is this iteration worse than a prior one?
  regression_vs_iteration: number | null; // which prior iteration was better?
  hypotheses: Array<{                  // required, min 1
    id: string;
    description: string;
    confidence: number;                // 0.0–1.0
    test_cost_usd: number;
    test_time_hours: number;
    evidence_for: string[];
    evidence_against: string[];
  }>;
  recommendation: DiagnosisRecommendation; // required
  abandon_criteria_triggered: string | null; // which criterion, if any
  change_request: {                    // sent to Agent 4
    changes: Array<{
      step_id: string | null;          // which step to change, or null for structural changes
      change_type: "modify" | "add" | "remove" | "reorder";
      description: string;
      rationale: string;
    }>;
  } | null;
  gap_addendum: Array<{               // sent to Agent 2
    stage: string;
    description: string;
    severity: GapSeverity;
    researchability: GapResearchability;
  }> | null;
  is_final: boolean;                   // true if abandon criteria triggered
}
```

### Versioning & Lineage Rules

1. **Immutability:** Once created, data objects are never modified in place. Updates create new versions.
2. **Playbook versions** are sequential integers. Every version links to its `previous_version_id` and includes a `change_summary`.
3. **Gap Reports** are mutable (gaps can be added/updated) but every change is timestamped and attributed to the adding agent (`added_by`).
4. **Execution Logs** are append-only. Actions cannot be deleted or modified after recording.
5. **Full lineage:** From any DiagnosisReport, you can trace back through PerformanceReport → ExecutionLog → ExecutionPlaybook (version N) → all prior versions → IdeaModel → source video.

### Rollback

If iteration N performs worse than iteration N-k:
1. Agent 7 detects regression and flags it
2. Agent 4 can create a new version (N+1) that reverts to the structure of version N-k
3. The revert is recorded as a new version with `change_summary: "Revert to v{N-k} structure due to regression detected in v{N}"`
4. The system never actually deletes or overwrites previous versions

---

## 7. Orchestration & Control Flow

### Orchestrator Design

The Orchestrator is NOT an LLM agent — it is a **deterministic state machine** implemented as code (not prompts). LLMs make mistakes; the orchestrator must not. It manages state transitions, data routing, error recovery, and budget enforcement with zero ambiguity.

**Implementation:** A state machine using LangGraph's `StateGraph` with typed state, conditional edges, and checkpoint persistence.

### State Machine — Detailed

```
                    ┌──────────────────────────────────────────────────┐
                    │                                                  │
                    ▼                                                  │
              ┌──────────┐                                            │
         ┌───►│ INGESTED │                                            │
         │    └────┬─────┘                                            │
         │         │                                                  │
         │         ├─ source.requires_review = false                  │
         │         │   └─► directly to ANALYZED                       │
         │         │                                                  │
         │         ├─ source.requires_review = true                   │
         │         │   └─► PENDING_REVIEW ──┬─ approved ──► ANALYZED  │
         │         │                        └─ rejected ──► (terminal)│
         │         │                                                  │
         │         └─ confidence < 0.3 ──► UNPROCESSABLE (terminal)   │
         │                                                            │
         │         ▼                                                  │
         │    ┌──────────┐                                            │
         │    │ ANALYZED │                                            │
         │    └────┬─────┘                                            │
         │         │ success                                          │
         │         ▼                                                  │
         │    ┌────────────┐                                          │
         │    │ RESEARCHED │◄────── (Agent 7 sends Gap Addendum) ─────┤
         │    └────┬───────┘                                          │
         │         │ success                                          │
         │         ▼                                                  │
         │    ┌──────────────┐                                        │
         │    │ SYNTHESIZED  │◄────── (Agent 7 sends Change Request) ─┤
         │    └────┬─────────┘                                        │
         │         │ human approves playbook                          │
         │         ▼                                                  │
         │    ┌───────────┐                                           │
         │    │ EXECUTING │                                           │
         │    └────┬──────┘                                           │
         │         │ execution complete                               │
         │         ▼                                                  │
         │    ┌────────────┐                                          │
         │    │ MONITORING │                                          │
         │    └────┬───────┘                                          │
         │         │ observation window met                           │
         │         ▼                                                  │
         │    ┌───────────┐     abandon criteria met     ┌───────────┐
         │    │ DIAGNOSED │─────────────────────────────►│ ABANDONED │
         │    └────┬──────┘                              └───────────┘
         │         │ tweak/pivot                              ▲
         │         │                                          │
         │         └──► iterate ──────────────────────────────┘
         │              (if human approves continuation)   (if human declines)
         │
         │    ┌───────────┐
         └────│  ERRORED  │ (any state can transition here)
              └───────────┘
```

### State Transition Rules

| From | To | Trigger | Guard Conditions |
|------|----|---------|-----------------|
| — | INGESTED | New URL submitted | URL is valid, not a duplicate, pre-processing validation passes |
| INGESTED | ANALYZED | Agent 1 completes (human source) | Idea Model passes validation (all required fields, confidence >= 0.3), source.requires_review = false |
| INGESTED | PENDING_REVIEW | Agent 1 completes (automation source) | Idea Model passes validation, source.requires_review = true |
| PENDING_REVIEW | ANALYZED | Human approves | Reviewer confirms the IdeaModel is worth pursuing |
| PENDING_REVIEW | REJECTED | Human rejects | Reviewer determines idea is not worth pursuing; reason logged |
| INGESTED | UNPROCESSABLE | Agent 1 classifies as non-business | classification_confidence < 0.3 |
| INGESTED | ERRORED | Agent 1 fails | Transcript unavailable after all fallbacks |
| ANALYZED | RESEARCHED | Agent 3 completes | At least 1 gap has been researched |
| RESEARCHED | SYNTHESIZED | Agent 4 completes | Playbook passes validation, MVT is defined, budget is set |
| SYNTHESIZED | EXECUTING | Human approves playbook | Budget authorized, credentials available |
| EXECUTING | MONITORING | All MVT steps complete | Execution log is non-empty |
| EXECUTING | ERRORED | Critical execution failure | Unrecoverable API error or budget exceeded |
| MONITORING | DIAGNOSED | Observation window met | Performance Report generated |
| DIAGNOSED | SYNTHESIZED | Tweak/pivot recommendation | Human approves continuation AND no abandon criteria triggered |
| DIAGNOSED | RESEARCHED | Research recommendation | Agent 7 produced Gap Addendum |
| DIAGNOSED | ABANDONED | Abandon criteria triggered | Human confirms (or human declines extension) |
| DIAGNOSED | SUCCEEDED | Working classification | Human confirms success |
| ANY | ERRORED | Unhandled exception | Error logged with full stack trace and state snapshot |

### Error Recovery

| Error Type | Recovery Strategy |
|------------|-------------------|
| **Transient API failure** (rate limit, timeout) | Retry with exponential backoff (max 3). If all retries fail, mark current agent step as `failed` and offer human: retry, skip, or abort. |
| **Credential failure** (expired token, revoked access) | Halt execution. Notify human. Provide re-authentication instructions. Resume from the exact failed step after re-auth. |
| **Agent produces invalid output** (fails schema validation) | Retry agent once with error context. If still invalid, mark as ERRORED, log the invalid output for debugging, notify human. |
| **Budget exceeded** | Immediately halt execution. No further API calls. Present human with spend summary and options. |
| **Stuck state** (no progress for configured timeout, default 1 hour) | Orchestrator detects via heartbeat. Kills the stuck agent. Transitions to ERRORED with state snapshot. |
| **Partial execution** (some steps completed, then failure) | Never re-execute completed steps. Resume from the first incomplete step. Execution Log tracks exactly where to resume. |

### Concurrency (Multiple Ideas)

Each idea has its own independent state machine instance. Ideas share:
- The global budget pool (total spend across all ideas tracked)
- API rate limit budgets (shared ceiling per external service)
- Human attention (approval requests are queued, not concurrent)

Ideas do NOT share:
- State — one idea's failure cannot corrupt another
- Data — no cross-contamination between idea artifacts
- Iteration counters

Maximum concurrent ideas: configurable, default 3. More than this dilutes human attention at approval gates.

---

## 8. Human-in-the-Loop Protocol

### Mandatory Approval Gates

Every gate blocks execution until human responds. Timeout after 72 hours → auto-pause (not auto-approve).

**Tier 1 — Always required, no exceptions:**
| Gate | When | What human reviews |
|------|------|-------------------|
| **Budget approval** | Before ANY action that costs money | Action description, estimated cost, cumulative spend, remaining budget |
| **Outreach approval** | Before contacting real people (email, DM, call) | Message content, recipient list/criteria, volume, compliance check |
| **Publication approval** | Before publishing content under your name/brand | Content, platform, audience, brand alignment |
| **Playbook approval** | Before first execution of any new playbook version | Full playbook, MVT design, budget, abandon criteria |
| **Abandon/extend decision** | When abandon criteria are triggered | Final Diagnosis Report, total spend, learnings, options |

**Tier 2 — Required unless explicitly pre-authorized:**
| Gate | When | What human reviews |
|------|------|-------------------|
| **Data scraping approval** | Before scraping any website for lead data | Target sites, data fields to collect, volume, legal considerations |
| **PII storage approval** | Before storing any personally identifiable information | What PII, why needed, how stored, retention period |
| **Third-party account creation** | Before creating accounts on external platforms | Platform, purpose, data shared with platform |
| **Iteration continuation** | At each iteration boundary | Diagnosis Report, recommended changes, spend-to-date |

**Tier 3 — Logged and auditable, no approval needed:**
| Action | Logging requirement |
|--------|-------------------|
| Research queries (YouTube/web search) | Query text, results count, time spent |
| Internal artifact creation (playbooks, reports) | Artifact ID, creation time |
| Analytics data collection from your own properties | Metrics collected, time range |

### Approval Request Format

Every approval request presented to the human includes:
1. **What** — exact action to be taken, in plain language
2. **Why** — which playbook step and which idea this serves
3. **Cost** — estimated dollar cost of this action
4. **Risk** — what could go wrong (e.g., "emails may bounce", "ad may underperform")
5. **Reversibility** — can this be undone? (landing page: yes. emails sent: no.)
6. **Context** — cumulative spend, iteration number, overall idea status

---

## 9. Budget & Cost Control Architecture

### Budget Hierarchy

```
Global Budget Pool ($X total across all ideas)
├── Idea Budget ($Y per idea, set at ingestion)
│   ├── Iteration Budget ($Z per cycle, auto-calculated: idea_budget / max_iterations)
│   │   ├── Step Budget (per-step estimated_cost from playbook)
│   │   └── Contingency (10% of iteration budget, reserved for retries/fallbacks)
│   └── Reserve (15% of idea budget, held for final iteration if needed)
└── Emergency Fund (5% of global budget, requires human approval to access)
```

### Budget Authorization Flow

```
Agent 5 wants to spend money
  │
  ▼
Budget Controller checks:
  1. Is step_cost ≤ remaining iteration budget?     ──► No ──► DENY
  2. Is cumulative_spend ≤ idea budget cap?          ──► No ──► DENY
  3. Is global_spend ≤ global budget pool?           ──► No ──► DENY
  4. Is this step in the approved playbook?           ──► No ──► DENY
  5. Does this action require human approval (Tier 1)? ──► Yes ──► QUEUE for human
  │
  ▼ All checks pass
AUTHORIZE with authorization_id
  │
  ▼
Agent 5 executes
  │
  ▼
Agent 5 reports actual_cost to Budget Controller
  │
  ▼
Budget Controller updates:
  - Step actual cost (may differ from estimate)
  - Iteration remaining budget
  - Cumulative spend
  - Global spend
```

### Cost Tracking Rules

1. **Pre-authorization required** — no external API call that incurs cost is made without a budget authorization ID.
2. **Actual cost recorded** — after every paid action, the actual cost is logged (estimated ≠ actual).
3. **Overspend handling** — if actual cost exceeds authorized amount by >20%, the step is flagged and human is notified. Future estimates for this action type are adjusted upward.
4. **Partial refund tracking** — if a paid action fails and a refund is issued (e.g., ad campaign cancelled), the refund is recorded and budget is restored.
5. **Currency** — all costs tracked in USD. Conversions use the rate at time of transaction.

### Cost Alerts

| Condition | Alert Level | Action |
|-----------|-------------|--------|
| Iteration spend > 80% of iteration budget | Warning | Notify human, continue |
| Idea spend > 70% of idea budget | Warning | Notify human, continue |
| Any single action costs >2x estimate | Alert | Flag for human review |
| Idea spend > 90% of idea budget | Critical | Halt execution, require human decision |
| Global spend > 80% of global pool | Critical | Pause all ideas, require human review |

---

## 10. Security & Privacy Architecture

### Data Classification

All data handled by the system falls into one of these classes:

| Class | Examples | Storage | Access | Retention |
|-------|----------|---------|--------|-----------|
| **Public** | YouTube transcripts, published content, public business info | Standard database | All agents | Indefinite |
| **Internal** | Playbooks, gap reports, diagnosis reports, execution logs | Standard database with access logging | All agents | Indefinite (audit requirement) |
| **Sensitive** | API keys, platform credentials, payment processor tokens | Encrypted vault (HashiCorp Vault or equivalent) | Execution Agent only, via vault API | Until revoked |
| **PII** | Email addresses, names, company names from lead lists | Encrypted at rest, PII-flagged columns | Execution Agent only, with approval | 90 days post-idea-completion, then purged |

### Credential Management

1. **No credentials in code or config files.** All secrets stored in the encrypted vault.
2. **Credential rotation:** API keys and tokens are rotated on a configurable schedule (default: 90 days).
3. **Least privilege:** Each agent gets credentials only for the services it needs. The Research Agent cannot access Stripe. The Monitoring Agent cannot send emails.
4. **Audit trail:** Every credential access is logged (who, when, what service, success/failure).

### PII Handling Rules

1. **Minimize collection:** Only collect PII that is directly necessary for the current playbook step.
2. **Approval required:** Storing PII requires Tier 2 human approval (see Section 8).
3. **Encryption at rest:** PII columns use AES-256 encryption.
4. **No PII in logs:** Execution logs, performance reports, and diagnosis reports redact PII. Use anonymized identifiers (e.g., "Lead #47" not "john@company.com").
5. **Retention limit:** PII is purged 90 days after the idea is abandoned or succeeds. Human can override with justification.
6. **No PII sent to LLMs:** When agents process data through LLM APIs, PII is stripped before sending. The LLM never sees real email addresses, names, or other identifiers.

### Compliance

| Regulation | Requirement | How we comply |
|------------|-------------|---------------|
| **CAN-SPAM** | Unsubscribe link, physical address, honest subject lines | Execution Agent enforces: all outbound email includes unsubscribe, physical address template, subject line reviewed at approval gate |
| **GDPR** (if targeting EU) | Right to erasure, lawful basis, data minimization | PII purge on request, legitimate interest basis documented per campaign, minimal collection |
| **Platform ToS** | Rate limits, anti-spam, no scraping violations | Per-platform rate ceilings configured in orchestrator. Scraping only public data. Volume limits enforced. |

### Security Boundaries Between Agents

```
┌─────────────────────────────────────────────┐
│              Orchestrator                     │
│  (sees all state, routes data, no secrets)    │
├─────────────────────────────────────────────┤
│  Agent 1-4, 6-7: Analysis Agents             │
│  - Read/write their own artifacts            │
│  - No access to credentials vault            │
│  - No access to PII columns                  │
│  - No external API calls (except search)     │
├─────────────────────────────────────────────┤
│  Agent 5: Execution Agent                    │
│  - Read playbook, write execution log        │
│  - Access to credentials vault (scoped)      │
│  - Access to PII (with approval)             │
│  - Makes external API calls                  │
├─────────────────────────────────────────────┤
│  Budget Controller                           │
│  - Read all spend data                       │
│  - Write authorization records               │
│  - No access to credentials or PII           │
└─────────────────────────────────────────────┘
```

---

## 11. Testing & Validation Strategy

### Test Levels

#### Level 1: Agent Unit Tests
Each agent is tested in isolation with mocked inputs and validated outputs.

| Agent | Test approach | Key test cases |
|-------|--------------|----------------|
| Agent 1 (Ingestion) | Feed known transcripts, validate extracted Idea Model against expected output | Missing transcript, non-business video, multi-idea video, hallucination detection |
| Agent 2 (Gap Analysis) | Feed known Idea Models, validate Gap Report against hand-labeled gaps | Complete idea (few gaps), terrible idea (many gaps), wrong model type |
| Agent 3 (Research) | Feed known gaps, mock YouTube API responses, validate credibility scoring | Conflicting sources, all low-quality, API failures, time-box enforcement |
| Agent 4 (Synthesis) | Feed known Idea Model + Gap Report + Dossier, validate playbook | Conflict resolution, MVT extraction, budget calculation, Change Request incorporation |
| Agent 5 (Execution) | Feed known playbook, mock all external APIs, validate execution log | API failures, budget denial, partial execution, rate limits |
| Agent 6 (Monitoring) | Feed known execution logs + mock analytics, validate Performance Report | Insufficient data, anomalies, slow-burn detection, missing analytics |
| Agent 7 (Diagnosis) | Feed known Performance Reports + historical data, validate recommendations | Regression detection, abandon criteria, oscillation detection |

#### Level 2: Integration Tests
Test agent-to-agent data flow with validated schemas.

- **Pipeline test:** URL → Agent 1 → Agent 2 → Agent 3 → Agent 4, validate that data flows correctly and schemas are valid at each handoff
- **Iteration test:** Full cycle including Agent 7 feedback loop, validate that Change Requests are correctly incorporated
- **Budget test:** End-to-end budget flow from authorization through spend tracking and alerts
- **Error propagation test:** Inject failures at each agent and verify the orchestrator handles them correctly

#### Level 3: Simulation / Sandbox Mode
Before running against real APIs and real money:

1. **Sandbox flag:** The entire system can run in sandbox mode where:
   - External APIs are replaced with mocks that return realistic data
   - No real emails are sent, no real ads are created, no real money is spent
   - The system behaves identically to production except for external side effects
2. **Scenario replay:** Any previous execution can be replayed from the Execution Log. The system replays the same inputs and verifies the same outputs, catching regressions when agent prompts or logic change.
3. **Deterministic seed:** LLM calls use temperature 0 and a fixed seed where possible, enabling reproducible test runs.

#### Level 4: Canary Execution
First real execution of any new playbook version:
- Uses minimum viable budget (smallest possible spend)
- Human monitors in real-time
- All tier 2 gates elevated to tier 1 (everything requires approval)
- If any metric deviates >50% from sandbox predictions, execution pauses automatically

### Regression Testing
When agent prompts, LLM models, or orchestrator logic change:
1. Run the full Level 1 + Level 2 test suite
2. Replay the 3 most recent scenario replays and diff outputs
3. If outputs differ materially, flag for human review before deploying the change

---

## 12. Versioning & Rollback Strategy

### What Is Versioned

| Artifact | Versioning Scheme | Rollback Method |
|----------|-------------------|-----------------|
| Execution Playbook | Sequential integer (v1, v2, ...) with `previous_version_id` | Agent 4 creates a new version that copies the structure of a prior version |
| Agent prompts | Git-versioned in the codebase | Git revert |
| Orchestrator logic | Git-versioned in the codebase | Git revert |
| Configuration (budgets, thresholds, rate limits) | Stored with timestamp; append-only | Create new config entry with old values |

### Playbook Rollback Protocol

When Agent 7 detects regression (current iteration worse than a prior one):

1. Agent 7 includes `regression_detected: true` and `regression_vs_iteration: N` in the Diagnosis Report
2. Human is presented with:
   - Performance comparison: current vs. iteration N
   - What changed between playbook version N and current version
   - Option to: (a) Revert to version N, (b) Try a different change, (c) Abandon
3. If revert is chosen, Agent 4 creates version N+1 with the structure of the target version
4. The revert is a NEW version (never overwrites history)

### Oscillation Detection

If the system alternates between two approaches (A→B→A→B) for 3+ iterations:
1. Agent 7 flags `oscillation_detected`
2. System halts iteration loop
3. Human chooses: commit to A, commit to B, or try C (a fundamentally different approach)

---

## 13. Build Sequence (Recommended Order)

Building this all at once is a mistake. Here's the recommended order, where each phase is independently useful:

### Phase 0: Operational Foundation
**Deliverable:** Logging, monitoring, CI/CD, credential management, and sandbox infrastructure.
**Value:** Everything built on top of this is observable, auditable, and safely testable from day one.
**Work:**
- Set up structured logging (all agent actions → centralized log store)
- Set up credential vault (HashiCorp Vault or AWS Secrets Manager)
- Set up CI/CD pipeline with automated Level 1 tests
- Implement the sandbox mode flag (mock external APIs)
- Set up alerting (Slack/email for errors and budget alerts)
- Implement the typed data schemas from Section 6 with validation
- Set up the Supabase database with proper encryption for PII columns
**Tech:** Docker, Supabase, HashiCorp Vault, GitHub Actions, structured logging library.

### Phase 1: Idea Analysis Pipeline (Agents 1 + 2)
**Deliverable:** You give it a YouTube URL, it gives you a structured idea model and a gap report.
**Value:** Even without execution, this saves you hours of analysis per video.
**Tech:** LangGraph StateGraph + Claude API + YouTube transcript API (yt-dlp free tier → Supadata fallback) + Zod schema validation.
**Tests:** Level 1 tests for Agents 1 and 2. Minimum 10 test videos covering different business model types.

### Phase 2: Research Loop (Agent 3)
**Deliverable:** For each gap, it finds and extracts relevant YouTube content with multi-signal credibility scoring.
**Value:** Turns a single video into a complete knowledge base on the topic.
**Tech:** YouTube Data API v3 + web search API + Reddit API + credibility scoring model.
**Tests:** Level 1 tests for Agent 3. Level 2 pipeline test (URL → gap report → research dossier).

### Phase 3: Playbook Generation (Agent 4)
**Deliverable:** A complete, step-by-step execution plan with MVT, budget, and abandon criteria.
**Value:** You now have a testable plan, not just an idea.
**Tech:** Claude API for synthesis + MVT framework + playbook schema validation.
**Tests:** Level 1 tests for Agent 4. Full Level 2 pipeline test. First sandbox simulation end-to-end.

### Phase 4: Orchestrator + Budget Controller
**Deliverable:** The deterministic state machine that manages the full lifecycle, plus budget authorization flow.
**Value:** The system can now safely manage ideas through the full loop with budget guardrails.
**Tech:** LangGraph StateGraph with checkpointing + Budget Controller module.
**Tests:** Level 2 integration tests. Error injection tests. Budget flow tests.

### Phase 5: Manual Execution with Tracking (Agent 5 + 6, manual mode)
**Deliverable:** You execute the plan manually, but the system tracks everything and collects metrics.
**Value:** You're now running structured experiments instead of winging it.
**Tech:** Execution logging + analytics integrations + dashboard + human approval UI.
**Tests:** Level 3 sandbox simulation. First canary execution with real (minimal) budget.

### Phase 6: Diagnosis and Iteration (Agent 7)
**Deliverable:** After each test, the system tells you what to change and why.
**Value:** You stop guessing about what's wrong and get data-driven pivot recommendations.
**Tech:** Claude API analysis over structured execution + performance data + regression detection.
**Tests:** Level 1 tests for Agent 7. Full Level 2 iteration tests (including Change Request → Agent 4 flow).

### Phase 7: Execution Automation (Agent 5, automated mode)
**Deliverable:** The system starts executing steps autonomously (with approval gates).
**Value:** Faster iteration cycles, more experiments per unit time.
**Tech:** API integrations with execution tools, workflow automation, PII handling, compliance checks.
**Tests:** Level 3 full sandbox runs. Level 4 canary executions. Security review of all external integrations.

---

## 14. Key Risks & Mitigations

| Risk | Mitigation | Verification |
|------|------------|--------------|
| LLM hallucination in gap analysis | Anchor analysis to the fixed reference framework; require transcript citation for every extracted claim; confidence scores with threshold | Level 1 tests with known-good transcripts; human review of first 20 Idea Models |
| Research agent finds low-quality sources | Multi-signal credibility model (Section 3, Agent 3); minimum 2-source corroboration; explicit conflict flagging | Track credibility scores over time; human spot-checks on research quality |
| Execution agent takes harmful actions | Tiered approval gates (Section 8); budget authorization flow (Section 9); sandbox mode for testing | Level 4 canary executions; audit log review |
| Over-iteration on a dead idea | Pre-committed abandon criteria (Section 3, Agent 7); circuit breaker on iteration count, spend, and time | Abandon criteria set and locked before first execution; human override requires documented justification |
| Confounding variables in diagnosis | Single-variable discipline enforced by Agent 7 (max 1 major change per iteration); queued changes for future iterations | Level 1 tests verify Agent 7 rejects multi-variable Change Requests |
| System becomes too complex to debug | Comprehensive structured logging (Phase 0); full data lineage; immutable execution logs; scenario replay | Level 3 replay tests; all agents log decision rationale |
| Analysis paralysis — researching forever | 30-minute time-box per gap; max 5 sources per gap; "good enough" thresholds | Time-box enforced by orchestrator; tracked in Research Dossier |
| Security breach / credential leak | Encrypted vault; agent security boundaries; no credentials in code; PII stripped from LLM calls | Security review at Phase 7; credential access audit log |
| Stale data misleading the system | Temporal awareness (Section 2); research recency scoring; data staleness flags at 30 days | Staleness checks at every iteration start |
| Regression across iterations | Regression detection in Agent 7; playbook versioning with rollback; oscillation detection | Level 2 iteration tests with deliberate regression scenarios |
| Legal/compliance violation | CAN-SPAM/GDPR compliance checks built into Execution Agent; scraping limited to public data; volume limits per platform | Compliance checklist in approval gate UI; legal review before Phase 7 |

---

## 15. Success Criteria for the System Itself

How do you know if this agent system is working?

- **Efficiency:** Time from "interesting YouTube video" to "running a test" drops from weeks to days
- **Completeness:** Gap reports consistently identify issues you wouldn't have caught yourself (validated by human review of first 20 ideas)
- **Research quality:** Supplementary content actually fills the gaps; credibility scores correlate with source quality (human spot-checks)
- **MVT quality:** The minimum viable test design consistently produces actionable signal with minimal spend (track signal-per-dollar across ideas)
- **Iteration speed:** Each cycle produces a measurably different (better or worse) outcome; no oscillation
- **Learning:** The system's diagnosis accuracy improves over multiple ideas (track prediction vs. actual for Agent 7's hypotheses)
- **Safety:** Zero unauthorized spend, zero compliance violations, zero PII leaks (audit log review)
- **ROI:** Cost of running the system (LLM API costs + tool costs + human review time) is less than the value of the successful ideas it finds

---

## 16. Technology Stack — Concrete Decisions

Decisions are made. Alternatives are noted for future reconsideration but are NOT the default.

### Core Stack (All Phases):
| Component | Decision | Rationale | Alternative (if this fails) |
|-----------|----------|-----------|----------------------------|
| **Orchestration** | LangGraph (StateGraph) | Deterministic state machine with typed state, conditional edges, checkpoint persistence. Built for exactly this use case. | Temporal (if we need distributed execution across machines) |
| **Primary LLM** | Claude API (claude-sonnet-4-6 for speed, claude-opus-4-6 for complex reasoning) | Best structured output quality, large context for transcript analysis. | GPT-4o (if Claude API has reliability issues) |
| **Data storage** | Supabase (PostgreSQL) | Already running locally in Docker. Typed schemas, row-level security, good for structured data. Existing infrastructure. | — |
| **Credential vault** | HashiCorp Vault (dev mode initially, production config for Phase 7) | Industry standard, fine-grained access policies, audit logging. | AWS Secrets Manager (if deploying to AWS) |
| **Language** | TypeScript (Node.js) | Type safety for schemas, good LLM SDK support, same language for all agents. | Python (if a critical library is Python-only) |

### Research Stack (Phase 1-3):
| Component | Decision | Rationale |
|-----------|----------|-----------|
| **Transcript extraction** | yt-dlp (free, primary) → Supadata API (fallback) | Tiered approach minimizes API costs. yt-dlp handles most videos for free. |
| **YouTube metadata** | YouTube Data API v3 | Standard, well-documented, sufficient free quota for research volumes. |
| **Web search** | Brave Search API | Privacy-respecting, good API, reasonable pricing. |
| **Schema validation** | Zod | TypeScript-native, runtime validation, good error messages. |

### Execution Stack (Phase 4-7):
| Component | Decision | Rationale |
|-----------|----------|-----------|
| **Landing pages** | Webflow API | Programmatic page creation, good templates, no-code editing for human review. |
| **Email sending** | Instantly | Built for cold outreach, handles warmup, deliverability tools, API access. |
| **CRM / lead tracking** | Supabase custom tables | We already have the database. No need for a separate tool until volume demands it. |
| **Analytics** | PostHog | Self-hostable, event-based, good API, covers web + product analytics. |
| **Human approval UI** | Slack bot (Phase 4-6) → custom web UI (Phase 7) | Slack is fast to build and where humans already are. Custom UI for scale. |
| **Notifications** | Slack webhooks | Integrated with approval UI. |

### Infrastructure:
| Component | Decision | Rationale |
|-----------|----------|-----------|
| **CI/CD** | GitHub Actions | Standard, free for private repos, good integration. |
| **Logging** | Pino (structured JSON) → Supabase `audit_log` table | Structured, searchable, no extra infrastructure. |
| **Deployment** | Docker Compose (local/dev) → Railway or Fly.io (production) | Start local, scale when needed. |

---

## 17. Open Questions to Resolve Before Building

Most original questions are now addressed in the document. Remaining:

1. **Scope:** Are you testing one idea at a time or running parallel experiments? (System supports up to 3 concurrent, configurable.)
2. **Budget:** What's the maximum you'll spend testing a single idea before abandoning it? (This sets `budget_cap_usd` per idea.)
3. **Idea types:** Are you focused on a specific category (e.g., digital services, e-commerce, content businesses) or any business idea? (Framework variants cover the main types; "other" is supported but less precise.)
4. **Your starting assets:** What do you already have? (Email list, website, social following, tools, budget) This defines what the execution agent can realistically do and which MVT types are available.
5. **Success definition:** What makes an idea "working"? First dollar of revenue? Consistent pipeline? Specific monthly revenue target? (This sets the success threshold in the MVT framework.)
