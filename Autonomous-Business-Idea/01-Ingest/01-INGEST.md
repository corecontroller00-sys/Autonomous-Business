# Stage 1: INGEST — Idea Ingestion Agent

## Purpose

Turn a raw source (YouTube video, blog post, Reddit thread, or podcast) into a structured, machine-readable business idea model. Currently supports YouTube videos; other source types are planned.

## Inputs

- YouTube URL (or playlist of URLs)
- Submission source: a registered source from the `submission_sources` table (e.g., `human`, `youtube_scraper`, `reddit_bot`). The source's `requires_review` flag determines whether the IdeaModel proceeds to ANALYZE automatically or waits for human confirmation.
- Optional: annotations — freeform text hint that steers extraction focus (see Annotations below)

### Annotations

Annotations are optional text hints the submitter attaches to a URL to guide extraction. They tell the INGEST agent which parts of the source material to weight higher or ignore entirely. Without annotations, the agent treats the entire source equally.

**Examples:**
- `"I'm most interested in the outreach strategy"` → agent emphasizes steps related to lead generation and outreach
- `"Ignore the crypto angle"` → agent skips or de-prioritizes cryptocurrency-related content
- `"Focus on the pricing model"` → agent pays extra attention to pricing, revenue, and economics sections

Annotations are stored alongside the submission and passed to the extraction prompt as additional context. They do not change the schema — they influence which parts of the source get extracted with higher confidence and more detail.

## Entry Point — How Submissions Arrive

### Submission Channels

| Channel | Submitter | How it works |
|---------|-----------|--------------|
| **API** | Human or automation | `POST /submissions` with `{ url, source, annotations? }`. Primary integration point for all channels. |
| **Web form** | Human | UI form submits to the API. Includes fields for URL, optional annotations, and a submit button. |
| **Telegram bot** | Human | User sends a YouTube URL (and optional message as annotation) to the bot. Bot calls the API. |
| **Automation tool** | Automation | External scripts, scrapers, or agents call the API with their registered `source` ID (e.g., `youtube_scraper`). |

All channels funnel into the same API endpoint. The web form and Telegram bot are thin wrappers around it. New automation tools are registered by inserting a row into `submission_sources` — no code changes required.

### Submission Flow

All submissions go through INGEST processing. The gate between INGEST and ANALYZE is controlled by the `requires_review` flag on the submission source.

```
URL submitted (any channel)
  │
  ├─ Pre-processing validation (see below)
  │   ├─ Fails → reject with error, do not queue
  │   └─ Passes ↓
  │
  ▼
INGEST queue → worker claims job (FOR UPDATE SKIP LOCKED) → INGEST processing runs
  │             (transcript extraction, LLM classification,
  │              1..N IdeaModels created and persisted)
  │
  ├─ INGEST fails (crash/API error) → submission.status = 'failed'
  │
  ├─ Source is not a business idea (confidence < 0.3) → submission.status = 'unprocessable'
  │
  ├─ INGEST succeeds (1 or more IdeaModels created), source.requires_review = false
  │   └─► submission.status = 'ingested' → each IdeaModel proceeds to 02-ANALYZE independently
  │
  └─ INGEST succeeds (1 or more IdeaModels created), source.requires_review = true
      └─► submission.status = 'pending_review'
          Human reviews all IdeaModels from this submission
          ├─ Approved  → submission.status = 'approved' → each IdeaModel proceeds to 02-ANALYZE
          └─ Rejected  → submission.status = 'rejected' (reason logged, stops here)
```

The gate is post-INGEST because:
- INGEST is cheap relative to the full pipeline (one transcript extraction + one LLM call vs. 7 subsequent stages of research, synthesis, execution, and monitoring)
- The human reviewer sees a structured IdeaModel — not a raw URL — which is far more useful for deciding whether the idea is worth pursuing
- Automation tools can submit in bulk without flooding the expensive downstream stages

The orchestrator determines gate behavior by joining to the source:

```sql
SELECT s.*, ss.requires_review
FROM submissions s
JOIN submission_sources ss ON ss.id = s.source
WHERE s.status = 'ingested';
-- requires_review = false → proceed to ANALYZE
-- requires_review = true  → set status = 'pending_review'
```

### Concurrency & Job Claiming

Workers claim queued submissions using `SELECT ... FOR UPDATE SKIP LOCKED` on the `submissions` table. This prevents two workers from picking up the same submission without requiring a dedicated message queue. Each worker sets `processing_started_at` and `processing_worker_id` when claiming a job.

**Stuck job recovery:** A periodic check (every 5 minutes) resets submissions stuck in `processing` for longer than 15 minutes back to `queued`. See `postgres-design.sql` for the exact queries.

### Pre-Processing Validation

These checks run before any URL enters any queue. They are cheap, fast, and do not require transcript extraction or LLM calls.

| Validation | Check | On failure |
|------------|-------|------------|
| URL format | Valid URL matching supported source patterns (youtube.com, youtu.be, reddit.com, etc.) | Reject: `INVALID_URL` |
| Duplicate check | `url` does not already exist in `submissions` table with an active status (not `rejected` or `failed`) | Reject: `DUPLICATE_URL` with link to existing submission |
| Source reachable | Source-type-specific check (see Source Reachability below) | Reject: `SOURCE_UNAVAILABLE` |
| Rate limit | Submitter has not exceeded submission cap per `rate_limits` table (configurable per source, default 10/hour for humans, 50/hour for automation) | Reject: `RATE_LIMITED` |

### Source Reachability

A simple HTTP HEAD request is unreliable for source validation — YouTube returns 200 for age-restricted, region-locked, and embedding-disabled videos that will fail at transcript extraction. Use source-type-specific checks instead:

| Source type | Check method | What it catches | What it misses |
|-------------|-------------|-----------------|----------------|
| **YouTube** | oEmbed endpoint: `GET https://www.youtube.com/oembed?url={url}&format=json` — returns 404 for genuinely unavailable videos, 200 with title/channel for valid ones | Deleted videos, private videos, non-existent IDs | Age-restricted (still returns 200), region-locked (depends on server region), videos with disabled captions |
| **Blog/Web** | HTTP HEAD with 5s timeout, follow redirects, accept 200–299 | Dead links, 404s, domain not found | Paywalled content, soft 404s (200 with "page not found" body) |
| **Reddit** | Reddit oEmbed: `GET https://www.reddit.com/oembed?url={url}` or HTTP HEAD | Deleted posts, banned subreddits | Private subreddits (may return 403, which is a valid signal) |
| **Podcast** | HTTP HEAD on the RSS feed URL | Dead feeds | Episodes removed from feed after publishing |

**Design note:** Source reachability is a best-effort pre-filter. It catches obviously dead URLs cheaply but cannot guarantee the source will be processable. The transcript extraction step (Section 4) handles all remaining failures gracefully — a URL that passes reachability but fails extraction is marked `failed`, not `unprocessable`.

**Bonus from YouTube oEmbed:** The 200 response includes `title` and `author_name` (channel name), which can be stored early on the submission record or passed to the extraction step — saving a metadata lookup later.

### Submission Record

Every submission is persisted to the `submissions` table before entering the INGEST queue, creating an audit trail regardless of outcome. See `postgres-design.sql` for the full schema.

Key status transitions:

| Status | Meaning |
|--------|---------|
| `pending_validation` | Just received, pre-processing checks not yet run |
| `queued` | Validated, waiting for INGEST processing |
| `processing` | INGEST agent is actively working on it |
| `ingested` | IdeaModel created — human submissions auto-proceed to ANALYZE |
| `pending_review` | Automation submissions: IdeaModel ready, awaiting human approval |
| `approved` | Human approved an automation submission → proceeds to ANALYZE |
| `rejected` | Human rejected an automation submission → stops here |
| `unprocessable` | Source is not a business idea (classification confidence < 0.3) or otherwise unsuitable for the pipeline |
| `failed` | INGEST processing failed (crash, API error, transcript unavailable after all fallbacks) |

## Responsibilities

- Extract full transcript (via YouTube API or whisper-based transcription)
- **Persist the raw transcript to `source_documents`** — store the source material in `AutonomousBusiness.source_documents` before LLM extraction. This ensures re-extraction is possible if the prompt improves or the source becomes unavailable. The `video_id` (extracted from the YouTube URL) is stored on both the `source_documents` and `idea_models` rows as a local cross-reference.
- Identify the core business model being proposed
- Classify the business model type (service, ecommerce, content_creator, marketplace, saas, community, devtool, other) to determine which reference framework variant applies
- Extract claimed steps/process into an ordered list
- Tag each step with a category from the `step_categories` lookup table: `infrastructure`, `tooling`, `market_research`, `audience_building`, `content_creation`, `lead_generation`, `outreach`, `conversion`, `pricing`, `fulfillment`, `distribution`, `retention`, `analytics`, `operations`, `other`
- Extract any specific tools, platforms, or services mentioned
- Extract any claimed metrics or outcomes ("I made $10k/month doing this")
- Flag the creator's assumptions (things stated as fact but not proven for your context)
- Estimate time-sensitivity: is this idea evergreen, trending, or time-boxed?

## Output

One or more structured **Idea Models** — each representing a distinct business idea extracted from the source. A single source (e.g., a "10 side hustles" video) may produce multiple IdeaModels, each tracked independently through the pipeline.

The relationship is: **submission 1 → N idea_models**. Each IdeaModel gets its own `idea_number` (1-indexed) and all share the same `total_ideas_in_source` count. Each proceeds independently to `02-ANALYZE` and beyond.

### Idea Model Schema

```typescript
interface IdeaModel {
  id: string;                          // UUID
  idea_number: number;                 // which idea within the source (1-indexed)
  total_ideas_in_source: number;       // how many ideas the LLM detected
  source: {
    url: string;                       // valid YouTube URL
    creator: string;                   // channel name
    published_date: string | null;     // ISO 8601, null if unknown or unparseable
    ingested_at: string;               // ISO 8601, auto-set
  };
  video_id: string | null;             // cross-ref to source_documents; null for non-YouTube sources
  source_type: "youtube_video" | "blog_post" | "reddit_post" | "podcast" | "other";
  business_model_type: BusinessModelType;
  classification_confidence: number;   // 0.0–1.0; below 0.3 = UNPROCESSABLE
  summary: string;                     // max 500 chars
  claimed_process: Array<{
    step_number: number;               // sequential starting at 1
    description: string;
    category: string;
    citation_timestamp_start: string | null; // MM:SS format; null for non-video sources
    citation_timestamp_end: string | null;   // MM:SS format; null for non-video sources
    citation_quote: string;            // max 300 chars, exact transcript text
    confidence: number;                // 0.0–1.0
  }>;
  claimed_metrics: Array<{
    metric_name: string;
    value: string;
    citation: string;                  // transcript excerpt
    verified: boolean;                 // default false
  }>;
  tools_mentioned: string[];
  assumptions: Array<{
    statement: string;
    risk_level: "high" | "medium" | "low";
    your_context: string;              // how your situation differs
  }>;
  category_tags: string[];
  time_sensitivity: "evergreen" | "trending" | "time_boxed" | "unknown";
  market_window_deadline: string | null;
}
```

## Failure Modes

| Failure | Detection | Response |
|---------|-----------|----------|
| Transcript unavailable (no captions, API down) | Empty/error response from transcript API | Fall back to Whisper transcription; if that fails, report to orchestrator as `UNPROCESSABLE` |
| Video is not a business idea (music, vlog, etc.) | Confidence score < 0.3 on business model classification | Set submission status to `unprocessable` with reason; orchestrator skips to next URL |
| Multiple ideas in one source | LLM detects multiple distinct business models (common in "10 side hustles" or "3 ways to make money" videos) | Each idea is extracted as a separate IdeaModel with its own `idea_number` (1-indexed). All share the same `submission_id` and `total_ideas_in_source`. Each proceeds independently through ANALYZE and beyond. |
| LLM hallucination in extraction | Claimed steps not grounded in transcript text | Every extracted step must include a transcript excerpt citation (timestamp + quote). Steps without citations are flagged `low_confidence` |

## State Transition

- **Enters:** When orchestrator pulls a URL from the INGEST queue (both human and automation submissions are processed)
- **Exits to:** `02-ANALYZE` on success — immediately for human submissions; after human approval for automation submissions
- **Exits to:** `PENDING_REVIEW` for automation submissions — IdeaModel is complete but awaits human confirmation before proceeding to ANALYZE
- **Exits to:** `UNPROCESSABLE` when source is not a business idea (classification confidence < 0.3)
- **Exits to:** `ERRORED` on failure (transcript unavailable after all fallbacks)

## Key Design Decisions

- What schema do you use for the Idea Model? (See schema above — this is the most important data structure in the whole system.)
- Do you support multiple input formats beyond YouTube (blog posts, podcasts, PDFs)?

## Tech Stack

### YouTube (implemented)
- YouTube transcript API (yt-dlp free tier, Supadata fallback)
- Whisper / Deepgram (fallback transcription)

### All source types
- Claude API (business model classification and extraction)
- Zod (schema validation)

### Other sources (planned, not yet implemented)
- Blog posts: web scraper → markdown (e.g., Firecrawl)
- Reddit: Reddit API → post + top comments
- Podcasts: RSS → audio URL → Whisper/Deepgram
- Other: generic web scrape → markdown
