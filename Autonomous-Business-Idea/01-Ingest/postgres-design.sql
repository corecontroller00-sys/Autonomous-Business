-- =============================================================================
-- INGEST STAGE: IdeaModel — Normalized Postgres Design
-- =============================================================================
-- Fully normalized representation of the IdeaModel TypeScript interface.
-- Each nested array/object in the schema gets its own table with foreign keys
-- back to idea_models.
--
-- Matches: 01-INGEST.md IdeaModel schema
-- =============================================================================

-- ---------------------------------------------------------------------------
-- TABLE: business_model_types (lookup)
-- Used by Stage 02 (ANALYZE) to select the correct framework variant.
-- Lookup table instead of enum so new types can be added with INSERT.
-- ---------------------------------------------------------------------------
CREATE TABLE business_model_types (
  id                 TEXT PRIMARY KEY,              -- e.g. 'service', 'saas', 'content_creator'
  label              TEXT NOT NULL,                 -- display name, e.g. 'Service Business'
  framework_variant  TEXT NOT NULL,                 -- which Stage 02 framework applies
  variant_notes      TEXT,                          -- key differences from the default framework
  active             BOOLEAN NOT NULL DEFAULT true, -- soft-delete: set false to retire a type
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Seed with initial types from 01-INGEST.md + framework mappings from 02-ANALYZE.md
INSERT INTO business_model_types (id, label, framework_variant, variant_notes) VALUES
  ('service',          'Service Business',              'default',          'All 8 stages apply directly'),
  ('ecommerce',        'E-commerce / Physical Product', 'default_supply',   'Default + Supply Chain: inventory, shipping, returns'),
  ('content_creator',  'Content / Creator Business',    'content',          'Audience Building replaces Traffic; add Monetization Diversity'),
  ('marketplace',      'Marketplace / Platform',        'platform',         'Two-sided acquisition; Chicken-and-egg stage; network effects'),
  ('saas',             'SaaS / Digital Product',        'saas',             'Add Onboarding & Activation, Churn Analysis; MRR-centric economics'),
  ('community',        'Community-Driven',              'community',        'Community building precedes monetization'),
  ('devtool',          'Open-Source / Developer Tools',  'devtool',          'Adoption ≠ revenue; Developer Experience, Commercial Conversion'),
  ('other',            'Other',                         'default',          'Falls back to default 8-stage framework');

-- ---------------------------------------------------------------------------
-- TABLE: submission_sources (lookup)
-- Identifies who/what submitted a URL. Lookup table so new automation tools
-- can be registered with a simple INSERT — with description, approval
-- behavior, and contact info.
-- ---------------------------------------------------------------------------
CREATE TABLE submission_sources (
  id                 TEXT PRIMARY KEY,              -- e.g. 'human', 'youtube_scraper', 'reddit_bot'
  label              TEXT NOT NULL,                 -- display name, e.g. 'YouTube Trend Scraper'
  description        TEXT,                          -- what this source does, how it finds URLs
  requires_review    BOOLEAN NOT NULL DEFAULT true, -- if true, submissions wait for human approval post-INGEST
  active             BOOLEAN NOT NULL DEFAULT true, -- soft-delete: set false to disable a source
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Seed with initial sources
INSERT INTO submission_sources (id, label, description, requires_review) VALUES
  ('human',           'Human User',           'Manual submission via web form, Telegram, or API',                false),
  ('automation',      'Generic Automation',    'Catch-all for unspecified automation tools',                     true);

CREATE TYPE submission_status AS ENUM (
  'pending_validation',        -- pre-processing checks not yet run
  'queued',                    -- validated, waiting for INGEST processing
  'processing',                -- INGEST agent is working on it
  'ingested',                  -- IdeaModel created; human submissions proceed to ANALYZE
  'pending_review',            -- automation submissions: IdeaModel ready, awaiting human approval
  'approved',                  -- human approved automation submission → proceeds to ANALYZE
  'rejected',                  -- human rejected automation submission → stops here
  'unprocessable',             -- source is not a business idea (confidence < 0.3) or otherwise unsuitable
  'failed'                     -- INGEST processing failed (crash, API error, etc.)
);

CREATE TYPE time_sensitivity AS ENUM (
  'evergreen',
  'trending',
  'time_boxed',
  'unknown'
);

CREATE TYPE risk_level AS ENUM (
  'high',
  'medium',
  'low'
);

CREATE TYPE source_type AS ENUM (
  'youtube_video',
  'blog_post',
  'reddit_post',
  'podcast',
  'other'
);

-- ---------------------------------------------------------------------------
-- TABLE: submissions
-- Every URL submission, regardless of source or outcome. Audit trail.
-- Created BEFORE INGEST processing. The gate between INGEST and ANALYZE
-- is controlled by status:
--   human submissions:     queued → processing → ingested → (auto-proceed to ANALYZE)
--   automation submissions: queued → processing → ingested → pending_review → approved/rejected
-- ---------------------------------------------------------------------------
CREATE TABLE submissions (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  url               TEXT NOT NULL,
  source            TEXT NOT NULL REFERENCES submission_sources(id),
  submitted_by      TEXT,                             -- user ID, bot ID, or automation tool name; null for anonymous/unauthenticated submissions
  annotations       TEXT,                             -- freeform hints to steer extraction focus (nullable free text)
  status            submission_status NOT NULL DEFAULT 'pending_validation',
  status_reason     TEXT,                            -- set on terminal statuses: rejection reason, failure cause, or unprocessable explanation
  submitted_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  processing_started_at TIMESTAMPTZ,                 -- set when worker claims job; used for stuck job detection
  processing_worker_id  TEXT,                         -- identifies which worker is processing; null when idle
  processing_completed_at TIMESTAMPTZ,               -- set when processing reaches a terminal status (ingested, failed, unprocessable)
  retry_count       INTEGER NOT NULL DEFAULT 0,       -- incremented on each stuck-job recovery; after 3 retries → 'failed' with MAX_RETRIES_EXCEEDED
  reviewed_at       TIMESTAMPTZ,                     -- when human confirmed/rejected (automation only)
  reviewed_by       TEXT                             -- who confirmed/rejected
);

CREATE UNIQUE INDEX idx_submissions_url ON submissions(url)
  WHERE status NOT IN ('rejected', 'failed', 'unprocessable');  -- allow re-submission of rejected/failed/unprocessable URLs
CREATE INDEX idx_submissions_status ON submissions(status);
CREATE INDEX idx_submissions_source ON submissions(source);

-- ---------------------------------------------------------------------------
-- TABLE: source_documents
-- Raw transcripts and source content for re-extraction. Replaces the external
-- ProcessVault cross-database dependency — all source material is stored
-- locally in AutonomousBusiness. One row per submission.
-- ---------------------------------------------------------------------------
CREATE TABLE source_documents (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  submission_id   UUID NOT NULL REFERENCES submissions(id),
  video_id        TEXT,                             -- YouTube video ID (nullable for non-YouTube sources)
  title           TEXT,
  channel_name    TEXT,
  source_type     source_type NOT NULL,
  raw_content     TEXT NOT NULL,                    -- full transcript or article text
  content_format  TEXT NOT NULL DEFAULT 'plain',    -- 'plain', 'vtt', 'srt', 'markdown'
  metadata        JSONB,                            -- flexible: duration, view count, published_date, etc.
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_source_docs_submission ON source_documents(submission_id);
CREATE INDEX idx_source_docs_video_id   ON source_documents(video_id);

-- ---------------------------------------------------------------------------
-- TABLE: rate_limits
-- Configurable rate limits per submission source. The orchestrator checks
-- this table during pre-processing validation to enforce submission caps.
-- ---------------------------------------------------------------------------
CREATE TABLE rate_limits (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  source          TEXT NOT NULL REFERENCES submission_sources(id),
  max_submissions INTEGER NOT NULL DEFAULT 10,      -- max submissions allowed within the window
  window_seconds  INTEGER NOT NULL DEFAULT 3600,    -- time window in seconds (default: 1 hour)
  active          BOOLEAN NOT NULL DEFAULT true,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),

  UNIQUE (source)
);

-- Seed with default rate limits
INSERT INTO rate_limits (source, max_submissions, window_seconds) VALUES
  ('human',      10, 3600),   -- 10 per hour for human users
  ('automation', 50, 3600);   -- 50 per hour for automation tools

-- ---------------------------------------------------------------------------
-- TABLE: idea_models (root)
-- One row per extracted business idea. A single submission can produce
-- multiple idea_models when the source contains several distinct business
-- ideas (common in "10 side hustles" or "3 ways to make money" videos).
--
-- The relationship is: submission 1 → N idea_models.
-- Each idea_model proceeds independently through ANALYZE and beyond.
-- The (submission_id, idea_number) pair is unique.
--
-- Raw source material is stored in source_documents (same database).
-- The INGEST pipeline MUST persist the raw transcript to source_documents
-- BEFORE creating idea_model rows, ensuring re-extraction is possible
-- if the prompt improves or the source becomes unavailable.
-- ---------------------------------------------------------------------------
CREATE TABLE idea_models (
  id                     UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  submission_id          UUID NOT NULL REFERENCES submissions(id),
  idea_number            INTEGER NOT NULL DEFAULT 1,    -- which idea within the source (1-indexed)
  total_ideas_in_source  INTEGER NOT NULL DEFAULT 1,    -- how many ideas the LLM detected in this source

  -- source fields (flattened — no need for a separate table for a 1:1 relation)
  source_url             TEXT NOT NULL,
  source_creator         TEXT NOT NULL,
  source_published_date  DATE,                          -- nullable: not all sources have a parseable publish date
  ingested_at            TIMESTAMPTZ NOT NULL DEFAULT now(),

  -- local reference: matches source_documents.video_id for YouTube sources
  video_id               TEXT,                          -- nullable: non-YouTube sources may not have a video_id

  source_type            source_type NOT NULL DEFAULT 'youtube_video',

  business_model_type    TEXT NOT NULL REFERENCES business_model_types(id),
  classification_confidence NUMERIC(3,2) NOT NULL CHECK (classification_confidence BETWEEN 0.0 AND 1.0),
  summary                TEXT NOT NULL CHECK (char_length(summary) <= 500),
  time_sensitivity       time_sensitivity NOT NULL DEFAULT 'unknown',
  market_window_deadline DATE,

  created_at             TIMESTAMPTZ NOT NULL DEFAULT now(),

  UNIQUE (submission_id, idea_number)
);

CREATE INDEX idx_idea_models_submission ON idea_models(submission_id);
CREATE INDEX idx_idea_models_video_id   ON idea_models(video_id);

-- ---------------------------------------------------------------------------
-- TABLE: step_categories (lookup)
-- Controlled vocabulary for claimed_process_steps.category.
-- Canonical source: idea-model-extraction-prompt.md Phase 4.
-- Lookup table so new categories can be added with INSERT.
-- ---------------------------------------------------------------------------
CREATE TABLE step_categories (
  id          TEXT PRIMARY KEY,              -- e.g. 'infrastructure', 'lead_generation'
  label       TEXT NOT NULL,                 -- display name, e.g. 'Lead Generation'
  description TEXT,                          -- what this category covers
  active      BOOLEAN NOT NULL DEFAULT true,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO step_categories (id, label, description) VALUES
  ('infrastructure',    'Infrastructure',     'Server setup, hosting, domain, environment configuration'),
  ('tooling',           'Tooling',            'Software, APIs, frameworks, and dev tools selection'),
  ('market_research',   'Market Research',    'Competitor analysis, audience research, niche validation'),
  ('audience_building', 'Audience Building',  'Growing followers, subscribers, community members'),
  ('content_creation',  'Content Creation',   'Producing posts, videos, articles, creative assets'),
  ('lead_generation',   'Lead Generation',    'Finding and capturing potential customer contacts'),
  ('outreach',          'Outreach',           'Cold email, DMs, calls, partnership pitches'),
  ('conversion',        'Conversion',         'Turning leads into paying customers'),
  ('pricing',           'Pricing',            'Pricing strategy, packaging, tiers, discounts'),
  ('fulfillment',       'Fulfillment',        'Delivering the product or service after sale'),
  ('distribution',      'Distribution',       'Channels for getting the product to customers'),
  ('retention',         'Retention',          'Keeping customers, reducing churn, repeat purchases'),
  ('analytics',         'Analytics',          'Tracking metrics, dashboards, performance measurement'),
  ('operations',        'Operations',         'Day-to-day business processes, hiring, legal, admin'),
  ('other',             'Other',              'Does not fit any defined category');

-- ---------------------------------------------------------------------------
-- TABLE: claimed_process_steps
-- Ordered steps extracted from the source. Each grounded by a citation.
-- ---------------------------------------------------------------------------
CREATE TABLE claimed_process_steps (
  id                       UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  idea_model_id            UUID NOT NULL REFERENCES idea_models(id) ON DELETE CASCADE,

  step_number              INTEGER NOT NULL CHECK (step_number >= 1),
  description              TEXT NOT NULL,
  category                 TEXT NOT NULL REFERENCES step_categories(id),

  -- transcript citation (grounds extraction in source material)
  citation_timestamp_start TEXT,                     -- MM:SS format; nullable for non-video sources
  citation_timestamp_end   TEXT,                     -- MM:SS format; nullable for non-video sources
  citation_quote           TEXT NOT NULL CHECK (char_length(citation_quote) <= 300),

  confidence               NUMERIC(3,2) NOT NULL CHECK (confidence BETWEEN 0.0 AND 1.0),

  UNIQUE (idea_model_id, step_number)
);

CREATE INDEX idx_steps_idea_model ON claimed_process_steps(idea_model_id);
CREATE INDEX idx_steps_category   ON claimed_process_steps(category);
CREATE INDEX idx_steps_confidence ON claimed_process_steps(confidence);

-- ---------------------------------------------------------------------------
-- TABLE: claimed_metrics
-- Every number/outcome the creator claims. All start as unverified.
-- ---------------------------------------------------------------------------
CREATE TABLE claimed_metrics (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  idea_model_id   UUID NOT NULL REFERENCES idea_models(id) ON DELETE CASCADE,

  metric_name     TEXT NOT NULL,                    -- e.g. "mrr", "total_views_week_1"
  value           TEXT NOT NULL,                    -- kept as text — "$588/month", "500,000+", "2.9x"
  citation        TEXT NOT NULL,                    -- transcript excerpt supporting the claim
  verified        BOOLEAN NOT NULL DEFAULT false,

  UNIQUE (idea_model_id, metric_name)
);

CREATE INDEX idx_metrics_idea_model ON claimed_metrics(idea_model_id);

-- ---------------------------------------------------------------------------
-- TABLE: tools_mentioned
-- Every tool, platform, or service referenced in the source.
-- ---------------------------------------------------------------------------
CREATE TABLE tools_mentioned (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  idea_model_id   UUID NOT NULL REFERENCES idea_models(id) ON DELETE CASCADE,

  tool_name       TEXT NOT NULL,

  UNIQUE (idea_model_id, tool_name)
);

CREATE INDEX idx_tools_idea_model ON tools_mentioned(idea_model_id);

-- ---------------------------------------------------------------------------
-- TABLE: assumptions
-- Things the creator stated as fact but are unproven for your context.
-- ---------------------------------------------------------------------------
CREATE TABLE assumptions (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  idea_model_id   UUID NOT NULL REFERENCES idea_models(id) ON DELETE CASCADE,

  statement       TEXT NOT NULL,
  risk_level      risk_level NOT NULL,
  your_context    TEXT NOT NULL                     -- how your situation differs
);

CREATE INDEX idx_assumptions_idea_model ON assumptions(idea_model_id);
CREATE INDEX idx_assumptions_risk       ON assumptions(risk_level);

-- ---------------------------------------------------------------------------
-- TABLE: category_tags
-- Freeform tags for the idea (e.g. "tiktok", "ai-automation", "app-marketing")
-- ---------------------------------------------------------------------------
CREATE TABLE category_tags (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  idea_model_id   UUID NOT NULL REFERENCES idea_models(id) ON DELETE CASCADE,

  tag             TEXT NOT NULL,

  UNIQUE (idea_model_id, tag)
);

CREATE INDEX idx_tags_idea_model ON category_tags(idea_model_id);

-- =============================================================================
-- SYSTEM-WIDE: API Cost Tracking
-- =============================================================================
-- Satisfies scaffold Constraint #2: "every dollar is logged with full lineage."
-- Shared across all 8 pipeline stages. Each external API call made during
-- processing is recorded here with lineage back to the submission and idea.
-- =============================================================================

CREATE TYPE pipeline_stage AS ENUM (
  'ingest',
  'analyze',
  'research',
  'synthesize',
  'execute',
  'monitor',
  'diagnose',
  'iterate'
);

-- ---------------------------------------------------------------------------
-- TABLE: api_calls_log
-- Every paid external API call, linked back to the submission/idea that
-- triggered it. Enables per-submission, per-idea, per-stage cost aggregation.
-- ---------------------------------------------------------------------------
CREATE TABLE api_calls_log (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  submission_id     UUID REFERENCES submissions(id),        -- nullable: some calls may not be submission-scoped
  idea_model_id     UUID REFERENCES idea_models(id),        -- nullable: call may happen before idea_model exists
  stage             pipeline_stage NOT NULL,                 -- which pipeline stage made this call

  service_name      TEXT NOT NULL,                           -- e.g. 'claude_api', 'supadata', 'whisper', 'youtube_data_api'
  operation         TEXT NOT NULL,                           -- e.g. 'extraction', 'classification', 'transcription'
  model_version     TEXT,                                    -- e.g. 'claude-sonnet-4-20250514', 'whisper-large-v3'; null for non-model APIs
  input_tokens      INTEGER,                                -- null for non-token-based APIs
  output_tokens     INTEGER,                                -- null for non-token-based APIs
  api_units         NUMERIC,                                -- generic unit count (e.g. YouTube quota units, Whisper minutes)
  api_unit_type     TEXT,                                    -- e.g. 'quota_units', 'minutes', 'requests'
  estimated_cost_usd NUMERIC(10,6) NOT NULL DEFAULT 0,      -- estimated cost in USD

  request_duration_ms INTEGER,                               -- how long the API call took
  success           BOOLEAN NOT NULL DEFAULT true,           -- false if the call failed
  error_message     TEXT,                                    -- set when success = false

  created_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_api_calls_submission   ON api_calls_log(submission_id);
CREATE INDEX idx_api_calls_idea_model   ON api_calls_log(idea_model_id);
CREATE INDEX idx_api_calls_stage        ON api_calls_log(stage);
CREATE INDEX idx_api_calls_service      ON api_calls_log(service_name);
CREATE INDEX idx_api_calls_created      ON api_calls_log(created_at);

-- =============================================================================
-- SYSTEM-WIDE: Audit Log
-- =============================================================================
-- Every state transition, human decision, and significant event is logged here.
-- Satisfies TechStack requirement: "Every decision is logged in audit_log."
-- Shared across all 8 pipeline stages.
-- =============================================================================

CREATE TABLE audit_log (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_type      TEXT NOT NULL,                           -- e.g. 'status_change', 'review_decision', 'retry', 'error'
  entity_type     TEXT NOT NULL,                           -- e.g. 'submission', 'idea_model', 'execution'
  entity_id       UUID NOT NULL,                           -- the ID of the entity this event relates to
  stage           pipeline_stage,                          -- nullable: some events (e.g. review) are not stage-specific
  actor           TEXT,                                    -- who/what triggered the event: user ID, worker ID, 'system', 'cron'
  old_value       JSONB,                                   -- previous state (e.g. {"status": "queued"})
  new_value       JSONB,                                   -- new state (e.g. {"status": "processing"})
  metadata        JSONB,                                   -- additional context (reason, error details, etc.)
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_audit_log_entity     ON audit_log(entity_type, entity_id);
CREATE INDEX idx_audit_log_event_type ON audit_log(event_type);
CREATE INDEX idx_audit_log_stage      ON audit_log(stage);
CREATE INDEX idx_audit_log_created    ON audit_log(created_at);

-- =============================================================================
-- SYSTEM-WIDE: n8n Workflow Run Tracking
-- =============================================================================
-- Links business pipeline steps to n8n execution IDs for full auditability.
-- Satisfies TechStack requirement: "n8n_workflow_runs table in AutonomousBusiness
-- links business steps to n8n execution IDs for full auditability."
-- Created in the initial migration even though n8n integration is deferred to
-- post-MVP — avoids a schema migration when n8n workflows come online.
-- =============================================================================

CREATE TABLE n8n_workflow_runs (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  submission_id     UUID REFERENCES submissions(id),        -- nullable: some workflows may not be submission-scoped
  idea_model_id     UUID REFERENCES idea_models(id),        -- nullable: workflow may run before idea_model exists
  stage             pipeline_stage NOT NULL,                 -- which pipeline stage this workflow belongs to
  n8n_workflow_id   TEXT NOT NULL,                           -- n8n workflow ID (from workflow_entity.id)
  n8n_workflow_name TEXT,                                    -- human-readable workflow name
  n8n_execution_id  TEXT NOT NULL,                           -- n8n execution ID (from execution_entity.id)
  status            TEXT NOT NULL DEFAULT 'running',         -- 'running', 'success', 'error', 'cancelled'
  started_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at      TIMESTAMPTZ,                            -- set when the n8n execution finishes
  error_message     TEXT,                                    -- set when status = 'error'
  metadata          JSONB,                                   -- additional execution context
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_n8n_runs_submission  ON n8n_workflow_runs(submission_id);
CREATE INDEX idx_n8n_runs_idea_model  ON n8n_workflow_runs(idea_model_id);
CREATE INDEX idx_n8n_runs_stage       ON n8n_workflow_runs(stage);
CREATE INDEX idx_n8n_runs_execution   ON n8n_workflow_runs(n8n_execution_id);

-- =============================================================================
-- CONCURRENCY: Worker Job Claim Pattern
-- =============================================================================
-- Workers claim queued submissions using SELECT ... FOR UPDATE SKIP LOCKED.
-- This prevents two workers from picking up the same submission and allows
-- concurrent processing without a dedicated message queue.
--
-- Claim query (run inside a transaction):
--
--   UPDATE submissions
--   SET status = 'processing',
--       processing_started_at = now(),
--       processing_worker_id = :worker_id
--   WHERE id = (
--     SELECT id FROM submissions
--     WHERE status = 'queued'
--     ORDER BY submitted_at ASC
--     FOR UPDATE SKIP LOCKED
--     LIMIT 1
--   )
--   RETURNING *;
--
-- Stuck job recovery (run periodically, e.g., every 5 minutes):
-- Resets submissions stuck in 'processing' for longer than the timeout.
-- Increments retry_count; after 3 retries, marks as 'failed' permanently.
--
-- Step 1: Permanently fail submissions that have exceeded max retries:
--
--   UPDATE submissions
--   SET status = 'failed',
--       status_reason = 'MAX_RETRIES_EXCEEDED',
--       processing_completed_at = now()
--   WHERE status = 'processing'
--     AND processing_started_at < now() - interval '15 minutes'
--     AND retry_count >= 3;
--
-- Step 2: Reset remaining stuck submissions back to queued:
--
--   UPDATE submissions
--   SET status = 'queued',
--       processing_started_at = NULL,
--       processing_worker_id = NULL,
--       retry_count = retry_count + 1
--   WHERE status = 'processing'
--     AND processing_started_at < now() - interval '15 minutes'
--     AND retry_count < 3;
--
-- Rate limit check query:
-- When submitted_by is known, rate limit per submitter identity.
-- When submitted_by is null (anonymous), rate limit per source globally.
-- NOTE: There is a TOCTOU race condition between this SELECT and the
-- subsequent INSERT. Under low MVP volume this is acceptable. For high
-- volume, use an advisory lock or serializable isolation for the
-- validation + insert pair.
--
--   SELECT COUNT(*) < rl.max_submissions AS allowed
--   FROM submissions s
--   JOIN rate_limits rl ON rl.source = :source AND rl.active = true
--   WHERE CASE
--           WHEN :submitted_by IS NOT NULL THEN s.submitted_by = :submitted_by
--           ELSE s.source = :source
--         END
--     AND s.submitted_at > now() - (rl.window_seconds || ' seconds')::interval;
-- =============================================================================
