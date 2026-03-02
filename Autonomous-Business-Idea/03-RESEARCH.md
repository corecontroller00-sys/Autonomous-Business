# Stage 3: RESEARCH — Research Agent

## Purpose

For each identified gap, find the best available content (starting with YouTube) that fills it.

## Inputs

- The Gap Report from Stage 2 (only gaps with status `open` and researchability != `experiment_only`)
- Search constraints (prefer recent content, prefer content from practitioners vs. gurus, etc.)

## Responsibilities

- For each gap, generate targeted search queries
- Search YouTube (and blogs, Reddit, forums) for content that addresses the specific gap
- Rank results by relevance, recency, and creator credibility using the multi-signal credibility model (below)
- Extract the relevant transcript segment — not the whole video, just the part that addresses the gap
- Evaluate whether the found content actually closes the gap or just partially addresses it
- If a gap can't be closed through research, flag it as `requires_experimentation`
- **Time-box:** Maximum 30 minutes of search time per gap. If not resolved, move on.
- **Source cap:** Maximum 5 sources per gap before moving on (diminishing returns)
- **Minimum corroboration:** 2+ sources required to score a gap as `fully_researched`

## Multi-Signal Credibility Model

Do NOT rely on any single signal. Score each source on all dimensions and weight the composite:

| Signal | Weight | What to Measure | Why It Matters |
|--------|--------|----------------|----------------|
| **Verifiable outcomes** | 0.30 | Does the creator show receipts, dashboards, client results with specific numbers? Are the numbers internally consistent? | "I made $10k" means nothing. A Stripe dashboard screenshot with timestamps is evidence. |
| **Practitioner indicators** | 0.25 | Does the creator describe failure modes, edge cases, and non-obvious details that only someone who's done this would know? | Gurus repeat theory. Practitioners describe the messy reality. |
| **Cross-source corroboration** | 0.20 | Do 2+ independent sources describe the same approach/outcome? | One source could be lying. Three saying the same thing reduces that risk. |
| **Recency** | 0.15 | Published within the last 12 months? Do the tools/platforms mentioned still exist and work the same way? | Business tactics decay fast. 2-year-old SEO advice is often wrong. |
| **Engagement quality** | 0.10 | Do comments include "I tried this and it worked" or "this is BS"? Ratio of substantive comments to generic praise? | Comments are a weak signal but can surface red flags. |

### Composite Score Calculation

```
credibility_score = (verifiable_outcomes × 0.30)
                  + (practitioner_indicators × 0.25)
                  + (cross_source_corroboration × 0.20)
                  + (recency × 0.15)
                  + (engagement_quality × 0.10)
```

Each sub-score is 0.0–1.0. Composite is 0.0–1.0.

### Credibility Thresholds

| Score | Interpretation |
|-------|---------------|
| 0.7–1.0 | High confidence — treat as reliable |
| 0.4–0.7 | Medium confidence — usable but flag as uncertain |
| 0.0–0.4 | Low confidence — use only if nothing better available; flag in playbook as high-risk |

## Conflict Resolution

When sources contradict each other (e.g., "cold email works" vs. "cold email is dead"):

1. Record both positions with their credibility scores
2. Note the specific context each source operates in (B2B vs B2C, industry, geography, scale)
3. Flag the conflict for Stage 4 to handle as an A/B test variable in the playbook
4. Do NOT pick a winner — let execution data decide

## Output

A **Research Dossier** — for each gap, the best available knowledge organized by source, with a composite credibility score.

### Research Dossier Schema

```typescript
interface ResearchDossier {
  id: string;                          // UUID
  gap_id: string;                      // FK → GapReport.gaps[].id
  researched_at: string;               // ISO 8601
  time_spent_seconds: number;          // for time-box tracking
  sources: Array<{
    url: string;
    creator: string;
    platform: "youtube" | "reddit" | "blog" | "forum" | "other";
    relevant_excerpt: string;          // max 1000 chars
    credibility_score: number;         // 0.0–1.0, composite
    credibility_breakdown: {
      verifiable_outcomes: number;
      practitioner_indicators: number;
      cross_source_corroboration: number;
      recency: number;
      engagement_quality: number;
    };
    gap_coverage: "full" | "partial" | "tangential";
  }>;
  conflicts: Array<{
    source_a_url: string;
    source_b_url: string;
    description: string;
    resolution: "a_b_test" | "context_dependent" | "unresolved";
  }>;
  synthesis_notes: string;             // max 2000 chars
  overall_coverage: "full" | "partial" | "minimal" | "none";
}
```

## Failure Modes

| Failure | Detection | Response |
|---------|-----------|----------|
| YouTube API rate limit or downtime | HTTP 429 or 5xx responses | Exponential backoff (3 retries); fall back to web search; if all fail, mark gap as `research_deferred` |
| All sources are low credibility | No source scores above 0.4 composite | Flag gap as `low_confidence_research` — playbook treats this step as high-risk with fallback |
| Research takes too long | 30-minute time-box exceeded | Accept best results so far, mark as `partially_researched` |
| Conflicting sources with equal credibility | Two sources disagree, both score > 0.6 | Record conflict, flag for A/B testing in execution |

## State Transition

- **Enters from:** `02-ANALYZE` (on success)
- **Exits to:** `04-SYNTHESIZE` (when all researchable gaps have been processed)

## Tech Stack

- YouTube Data API v3 (search and metadata)
- yt-dlp (transcript extraction, free tier)
- Supadata API (transcript fallback)
- Brave Search API (web search)
- Reddit API (community sentiment)
- Claude API (relevance scoring, credibility assessment)
