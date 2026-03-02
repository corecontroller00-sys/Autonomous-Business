# More Information Needed — Stage 1: INGEST

Ideas and options that are deferred for now but worth revisiting.

---

## CLI Command as Submission Channel

A CLI command (e.g., `ingest add <url> --annotation "focus on pricing"`) could serve as a power-user interface for submitting URLs directly from the terminal. Useful for:

- Developers testing the pipeline locally
- Batch submissions from a shell script (`cat urls.txt | xargs -I{} ingest add {}`)
- Integration with other CLI tools (yt-dlp, scrapers)

**Why deferred:** Not needed for MVP. The API endpoint covers all current needs, and a CLI would be a thin wrapper around it. Revisit when there's a developer workflow that would benefit from terminal-native submission.

**Open questions:**
- Should the CLI authenticate the same way as the API?
- Should it support `--source automation` to trigger the human review flow?
- Should it support piping a playlist file?

---

## Message Queue as Processing Infrastructure

Currently, the spec describes an "INGEST queue" and "REVIEW queue" conceptually but does not specify the implementation. A dedicated message queue (e.g., BullMQ/Redis, RabbitMQ, or Supabase Realtime + database-backed queue) could be valuable for:

### Why a message queue might be useful

- **Decoupling submission from processing.** The API responds immediately ("submission received") without waiting for transcript extraction or LLM calls to complete. The INGEST agent picks up work asynchronously.
- **Retry and failure handling.** If INGEST fails mid-processing (API timeout, rate limit), the message stays in the queue and can be retried automatically with backoff — without the submitter re-submitting.
- **Concurrency control.** A queue lets you limit how many URLs are being processed simultaneously (e.g., max 3 concurrent INGEST jobs), preventing API cost spikes and rate limit issues.
- **Prioritization.** Human submissions could be placed in a higher-priority queue than confirmed automation submissions.
- **Visibility.** Queue depth and processing times give you operational metrics — "there are 47 URLs waiting, average processing time is 3 minutes" — which help with capacity planning.
- **Playlist handling.** A playlist of 50 URLs can be exploded into 50 individual queue messages, each processed independently with its own retry logic.

### Options to evaluate

| Option | Pros | Cons |
|--------|------|------|
| **Database-backed queue** (Postgres + polling) | No new infrastructure; uses existing Supabase | Polling latency; not designed for high throughput |
| **BullMQ + Redis** | Battle-tested, great retry/backoff, dashboard (Bull Board) | Adds Redis dependency |
| **Supabase Realtime** | Already in the stack; event-driven | Less mature for queue patterns; no built-in retry |
| **RabbitMQ** | Purpose-built, very reliable | Heavyweight for MVP; ops overhead |

**Why deferred:** For MVP, a database-backed queue using `SELECT ... FOR UPDATE SKIP LOCKED` on the submissions table is implemented (see `postgres-design.sql` concurrency section). This handles concurrent workers and stuck job recovery. Revisit a dedicated message queue when submission volume or reliability requirements exceed what Postgres polling can handle.

---

## ~~Cost and Token Tracking~~ (RESOLVED)

Resolved: The `api_calls_log` table has been added to `postgres-design.sql` as a system-wide table shared across all 8 pipeline stages. It tracks service name, operation, model version, token counts, generic API units, estimated cost in USD, request duration, and success/failure — with foreign keys back to both `submissions` and `idea_models` for full lineage.

---

## Playlist / Batch Submission Grouping

The spec says inputs include "YouTube URL (or playlist of URLs)" and the queue section describes exploding a playlist into individual messages. But there is no grouping mechanism — 50 submissions from a single playlist are indistinguishable from 50 independent submissions.

### What's missing

- No `batch_id` or `playlist_id` on the `submissions` table
- No parent-child relationship (a "batch" submission that spawns individual submissions)
- No way to query "show me all ideas from that playlist I submitted"
- No way to cancel or pause a batch in progress

### Options to evaluate

| Option | Pros | Cons |
|--------|------|------|
| **`batch_id` column on submissions** | Simple nullable UUID column; group by batch. Minimal schema change | No metadata about the batch itself (source playlist URL, who submitted it, total count) |
| **`submission_batches` table + FK** | Full batch entity with metadata, status, progress tracking. Supports cancel/pause per batch | Extra table and join; more orchestrator logic |
| **Self-referential FK** (`parent_submission_id`) | A playlist submission is itself a row; child submissions link back to it | Mixes two concepts (batch container vs. processable submission) in one table |

**Why deferred:** Individual URL submission is sufficient for MVP. Playlist support is mentioned in the spec but not critical path. Revisit when automation tools start submitting playlists or when batch operations (cancel, pause, retry-all) are needed.

---

## Multi-Source Content Acquisition

The INGEST spec and extraction prompt describe support for multiple source types (YouTube videos, blog posts, Reddit threads, podcasts), but only YouTube content acquisition is implemented. The LLM extraction step already handles multiple source types — the gap is in acquiring raw content from non-YouTube sources.

### What's needed

A pluggable content acquisition layer that, given a URL, determines the source type and returns raw text suitable for the extraction prompt:

| Source type | Acquisition method | Output |
|-------------|-------------------|--------|
| **YouTube** (implemented) | yt-dlp transcript → Supadata fallback → Whisper fallback | Timestamped transcript text |
| **Blog post** (planned) | Web scraper → markdown (e.g., Firecrawl, Jina Reader) | Article body as markdown |
| **Reddit thread** (planned) | Reddit API → post body + top N comments | Structured text (post + comments) |
| **Podcast** (planned) | RSS feed → audio URL → Whisper/Deepgram transcription | Timestamped transcript text |
| **Other web page** (planned) | Generic web scrape → markdown | Page content as markdown |

### Design considerations

- **Source detection:** URL pattern matching to determine source type (e.g., `youtube.com` → YouTube, `reddit.com/r/` → Reddit). The pre-processing validation step already checks URL patterns — extend this to classify source type.
- **Shared interface:** Each acquirer should return a common shape (`{ source_type, raw_text, metadata }`) so the extraction prompt receives consistent input regardless of source.
- **Citation differences:** YouTube sources have timestamps; blog posts have paragraph positions; Reddit has comment authors. The `citation_timestamp_start` / `citation_timestamp_end` fields on `claimed_process` are already nullable for non-video sources — but a more general `citation_location` field may be needed.
- **Source document storage:** All raw source material is stored in `AutonomousBusiness.source_documents`. The table already supports multiple source types via the `source_type` enum and flexible `metadata` JSONB column — no new tables needed for non-YouTube sources.
- **Cost profile:** YouTube transcripts are free (yt-dlp) or cheap (Supadata). Blog scraping is free or near-free. Podcast transcription is expensive (per-minute Whisper/Deepgram pricing) — consider whether to support this at MVP.

### Suggested implementation order

1. Blog posts (simplest — just web scrape to markdown)
2. Reddit threads (API is well-documented, structured data)
3. Podcasts (most complex — requires audio transcription infrastructure)

**Why deferred:** YouTube is the primary and highest-value source for business idea content. The extraction prompt already handles multi-source input, so adding new source types is an acquisition-layer concern, not an extraction-layer concern. Revisit when users request non-YouTube sources or when the submission channels start receiving non-YouTube URLs.
