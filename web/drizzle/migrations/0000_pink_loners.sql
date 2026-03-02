CREATE TYPE "public"."pipeline_stage" AS ENUM('ingest', 'analyze', 'research', 'synthesize', 'execute', 'monitor', 'diagnose', 'iterate');--> statement-breakpoint
CREATE TYPE "public"."risk_level" AS ENUM('high', 'medium', 'low');--> statement-breakpoint
CREATE TYPE "public"."source_type" AS ENUM('youtube_video', 'blog_post', 'reddit_post', 'podcast', 'other');--> statement-breakpoint
CREATE TYPE "public"."submission_status" AS ENUM('pending_validation', 'queued', 'processing', 'ingested', 'pending_review', 'approved', 'rejected', 'unprocessable', 'failed');--> statement-breakpoint
CREATE TYPE "public"."time_sensitivity" AS ENUM('evergreen', 'trending', 'time_boxed', 'unknown');--> statement-breakpoint
CREATE TABLE "api_calls_log" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"submission_id" uuid,
	"idea_model_id" uuid,
	"stage" "pipeline_stage" NOT NULL,
	"service_name" text NOT NULL,
	"operation" text NOT NULL,
	"model_version" text,
	"input_tokens" integer,
	"output_tokens" integer,
	"api_units" numeric,
	"api_unit_type" text,
	"estimated_cost_usd" numeric(10, 6) DEFAULT '0' NOT NULL,
	"request_duration_ms" integer,
	"success" boolean DEFAULT true NOT NULL,
	"error_message" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "assumptions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"idea_model_id" uuid NOT NULL,
	"statement" text NOT NULL,
	"risk_level" "risk_level" NOT NULL,
	"your_context" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "audit_log" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"event_type" text NOT NULL,
	"entity_type" text NOT NULL,
	"entity_id" uuid NOT NULL,
	"stage" "pipeline_stage",
	"actor" text,
	"old_value" jsonb,
	"new_value" jsonb,
	"metadata" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "business_model_types" (
	"id" text PRIMARY KEY NOT NULL,
	"label" text NOT NULL,
	"framework_variant" text NOT NULL,
	"variant_notes" text,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "category_tags" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"idea_model_id" uuid NOT NULL,
	"tag" text NOT NULL,
	CONSTRAINT "category_tags_idea_tag_unique" UNIQUE("idea_model_id","tag")
);
--> statement-breakpoint
CREATE TABLE "claimed_metrics" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"idea_model_id" uuid NOT NULL,
	"metric_name" text NOT NULL,
	"value" text NOT NULL,
	"citation" text NOT NULL,
	"verified" boolean DEFAULT false NOT NULL,
	CONSTRAINT "claimed_metrics_idea_metric_unique" UNIQUE("idea_model_id","metric_name")
);
--> statement-breakpoint
CREATE TABLE "claimed_process_steps" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"idea_model_id" uuid NOT NULL,
	"step_number" integer NOT NULL,
	"description" text NOT NULL,
	"category" text NOT NULL,
	"citation_timestamp_start" text,
	"citation_timestamp_end" text,
	"citation_quote" text NOT NULL,
	"confidence" numeric(3, 2) NOT NULL,
	CONSTRAINT "claimed_steps_idea_step_unique" UNIQUE("idea_model_id","step_number"),
	CONSTRAINT "step_number_positive" CHECK ("claimed_process_steps"."step_number" >= 1),
	CONSTRAINT "step_confidence_range" CHECK ("claimed_process_steps"."confidence" BETWEEN 0.0 AND 1.0),
	CONSTRAINT "citation_quote_length" CHECK (char_length("claimed_process_steps"."citation_quote") <= 300)
);
--> statement-breakpoint
CREATE TABLE "idea_models" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"submission_id" uuid NOT NULL,
	"idea_number" integer DEFAULT 1 NOT NULL,
	"total_ideas_in_source" integer DEFAULT 1 NOT NULL,
	"source_url" text NOT NULL,
	"source_creator" text NOT NULL,
	"source_published_date" date,
	"ingested_at" timestamp with time zone DEFAULT now() NOT NULL,
	"video_id" text,
	"source_type" "source_type" DEFAULT 'youtube_video' NOT NULL,
	"business_model_type" text NOT NULL,
	"classification_confidence" numeric(3, 2) NOT NULL,
	"summary" text NOT NULL,
	"time_sensitivity" time_sensitivity DEFAULT 'unknown' NOT NULL,
	"market_window_deadline" date,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "idea_models_submission_idea_unique" UNIQUE("submission_id","idea_number"),
	CONSTRAINT "classification_confidence_range" CHECK ("idea_models"."classification_confidence" BETWEEN 0.0 AND 1.0),
	CONSTRAINT "summary_length" CHECK (char_length("idea_models"."summary") <= 500)
);
--> statement-breakpoint
CREATE TABLE "n8n_workflow_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"submission_id" uuid,
	"idea_model_id" uuid,
	"stage" "pipeline_stage" NOT NULL,
	"n8n_workflow_id" text NOT NULL,
	"n8n_workflow_name" text,
	"n8n_execution_id" text NOT NULL,
	"status" text DEFAULT 'running' NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"completed_at" timestamp with time zone,
	"error_message" text,
	"metadata" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "rate_limits" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"source" text NOT NULL,
	"max_submissions" integer DEFAULT 10 NOT NULL,
	"window_seconds" integer DEFAULT 3600 NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "rate_limits_source_unique" UNIQUE("source")
);
--> statement-breakpoint
CREATE TABLE "source_documents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"submission_id" uuid NOT NULL,
	"video_id" text,
	"title" text,
	"channel_name" text,
	"source_type" "source_type" NOT NULL,
	"raw_content" text NOT NULL,
	"content_format" text DEFAULT 'plain' NOT NULL,
	"metadata" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "step_categories" (
	"id" text PRIMARY KEY NOT NULL,
	"label" text NOT NULL,
	"description" text,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "submission_sources" (
	"id" text PRIMARY KEY NOT NULL,
	"label" text NOT NULL,
	"description" text,
	"requires_review" boolean DEFAULT true NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "submissions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"url" text NOT NULL,
	"source" text NOT NULL,
	"submitted_by" text,
	"annotations" text,
	"status" "submission_status" DEFAULT 'pending_validation' NOT NULL,
	"status_reason" text,
	"submitted_at" timestamp with time zone DEFAULT now() NOT NULL,
	"processing_started_at" timestamp with time zone,
	"processing_worker_id" text,
	"processing_completed_at" timestamp with time zone,
	"retry_count" integer DEFAULT 0 NOT NULL,
	"reviewed_at" timestamp with time zone,
	"reviewed_by" text
);
--> statement-breakpoint
CREATE TABLE "tools_mentioned" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"idea_model_id" uuid NOT NULL,
	"tool_name" text NOT NULL,
	CONSTRAINT "tools_idea_tool_unique" UNIQUE("idea_model_id","tool_name")
);
--> statement-breakpoint
ALTER TABLE "api_calls_log" ADD CONSTRAINT "api_calls_log_submission_id_submissions_id_fk" FOREIGN KEY ("submission_id") REFERENCES "public"."submissions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "api_calls_log" ADD CONSTRAINT "api_calls_log_idea_model_id_idea_models_id_fk" FOREIGN KEY ("idea_model_id") REFERENCES "public"."idea_models"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assumptions" ADD CONSTRAINT "assumptions_idea_model_id_idea_models_id_fk" FOREIGN KEY ("idea_model_id") REFERENCES "public"."idea_models"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "category_tags" ADD CONSTRAINT "category_tags_idea_model_id_idea_models_id_fk" FOREIGN KEY ("idea_model_id") REFERENCES "public"."idea_models"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "claimed_metrics" ADD CONSTRAINT "claimed_metrics_idea_model_id_idea_models_id_fk" FOREIGN KEY ("idea_model_id") REFERENCES "public"."idea_models"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "claimed_process_steps" ADD CONSTRAINT "claimed_process_steps_idea_model_id_idea_models_id_fk" FOREIGN KEY ("idea_model_id") REFERENCES "public"."idea_models"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "claimed_process_steps" ADD CONSTRAINT "claimed_process_steps_category_step_categories_id_fk" FOREIGN KEY ("category") REFERENCES "public"."step_categories"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "idea_models" ADD CONSTRAINT "idea_models_submission_id_submissions_id_fk" FOREIGN KEY ("submission_id") REFERENCES "public"."submissions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "idea_models" ADD CONSTRAINT "idea_models_business_model_type_business_model_types_id_fk" FOREIGN KEY ("business_model_type") REFERENCES "public"."business_model_types"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "n8n_workflow_runs" ADD CONSTRAINT "n8n_workflow_runs_submission_id_submissions_id_fk" FOREIGN KEY ("submission_id") REFERENCES "public"."submissions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "n8n_workflow_runs" ADD CONSTRAINT "n8n_workflow_runs_idea_model_id_idea_models_id_fk" FOREIGN KEY ("idea_model_id") REFERENCES "public"."idea_models"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rate_limits" ADD CONSTRAINT "rate_limits_source_submission_sources_id_fk" FOREIGN KEY ("source") REFERENCES "public"."submission_sources"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "source_documents" ADD CONSTRAINT "source_documents_submission_id_submissions_id_fk" FOREIGN KEY ("submission_id") REFERENCES "public"."submissions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "submissions" ADD CONSTRAINT "submissions_source_submission_sources_id_fk" FOREIGN KEY ("source") REFERENCES "public"."submission_sources"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tools_mentioned" ADD CONSTRAINT "tools_mentioned_idea_model_id_idea_models_id_fk" FOREIGN KEY ("idea_model_id") REFERENCES "public"."idea_models"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_api_calls_submission" ON "api_calls_log" USING btree ("submission_id");--> statement-breakpoint
CREATE INDEX "idx_api_calls_idea_model" ON "api_calls_log" USING btree ("idea_model_id");--> statement-breakpoint
CREATE INDEX "idx_api_calls_stage" ON "api_calls_log" USING btree ("stage");--> statement-breakpoint
CREATE INDEX "idx_api_calls_service" ON "api_calls_log" USING btree ("service_name");--> statement-breakpoint
CREATE INDEX "idx_api_calls_created" ON "api_calls_log" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "idx_assumptions_idea_model" ON "assumptions" USING btree ("idea_model_id");--> statement-breakpoint
CREATE INDEX "idx_assumptions_risk" ON "assumptions" USING btree ("risk_level");--> statement-breakpoint
CREATE INDEX "idx_audit_log_entity" ON "audit_log" USING btree ("entity_type","entity_id");--> statement-breakpoint
CREATE INDEX "idx_audit_log_event_type" ON "audit_log" USING btree ("event_type");--> statement-breakpoint
CREATE INDEX "idx_audit_log_stage" ON "audit_log" USING btree ("stage");--> statement-breakpoint
CREATE INDEX "idx_audit_log_created" ON "audit_log" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "idx_tags_idea_model" ON "category_tags" USING btree ("idea_model_id");--> statement-breakpoint
CREATE INDEX "idx_metrics_idea_model" ON "claimed_metrics" USING btree ("idea_model_id");--> statement-breakpoint
CREATE INDEX "idx_steps_idea_model" ON "claimed_process_steps" USING btree ("idea_model_id");--> statement-breakpoint
CREATE INDEX "idx_steps_category" ON "claimed_process_steps" USING btree ("category");--> statement-breakpoint
CREATE INDEX "idx_steps_confidence" ON "claimed_process_steps" USING btree ("confidence");--> statement-breakpoint
CREATE INDEX "idx_idea_models_submission" ON "idea_models" USING btree ("submission_id");--> statement-breakpoint
CREATE INDEX "idx_idea_models_video_id" ON "idea_models" USING btree ("video_id");--> statement-breakpoint
CREATE INDEX "idx_n8n_runs_submission" ON "n8n_workflow_runs" USING btree ("submission_id");--> statement-breakpoint
CREATE INDEX "idx_n8n_runs_idea_model" ON "n8n_workflow_runs" USING btree ("idea_model_id");--> statement-breakpoint
CREATE INDEX "idx_n8n_runs_stage" ON "n8n_workflow_runs" USING btree ("stage");--> statement-breakpoint
CREATE INDEX "idx_n8n_runs_execution" ON "n8n_workflow_runs" USING btree ("n8n_execution_id");--> statement-breakpoint
CREATE INDEX "idx_source_docs_submission" ON "source_documents" USING btree ("submission_id");--> statement-breakpoint
CREATE INDEX "idx_source_docs_video_id" ON "source_documents" USING btree ("video_id");--> statement-breakpoint
CREATE UNIQUE INDEX "idx_submissions_url" ON "submissions" USING btree ("url") WHERE status NOT IN ('rejected', 'failed', 'unprocessable');--> statement-breakpoint
CREATE INDEX "idx_submissions_status" ON "submissions" USING btree ("status");--> statement-breakpoint
CREATE INDEX "idx_submissions_source" ON "submissions" USING btree ("source");--> statement-breakpoint
CREATE INDEX "idx_tools_idea_model" ON "tools_mentioned" USING btree ("idea_model_id");--> statement-breakpoint
-- =============================================================================
-- SEED DATA: Lookup tables (structural — application requires these rows)
-- =============================================================================
INSERT INTO "business_model_types" ("id", "label", "framework_variant", "variant_notes") VALUES
  ('service',         'Service Business',              'default',         'All 8 stages apply directly'),
  ('ecommerce',       'E-commerce / Physical Product', 'default_supply',  'Default + Supply Chain: inventory, shipping, returns'),
  ('content_creator', 'Content / Creator Business',    'content',         'Audience Building replaces Traffic; add Monetization Diversity'),
  ('marketplace',     'Marketplace / Platform',        'platform',        'Two-sided acquisition; Chicken-and-egg stage; network effects'),
  ('saas',            'SaaS / Digital Product',        'saas',            'Add Onboarding & Activation, Churn Analysis; MRR-centric economics'),
  ('community',       'Community-Driven',              'community',       'Community building precedes monetization'),
  ('devtool',         'Open-Source / Developer Tools', 'devtool',         'Adoption ≠ revenue; Developer Experience, Commercial Conversion'),
  ('other',           'Other',                         'default',         'Falls back to default 8-stage framework');--> statement-breakpoint
INSERT INTO "submission_sources" ("id", "label", "description", "requires_review") VALUES
  ('human',      'Human User',        'Manual submission via web form, Telegram, or API', false),
  ('automation', 'Generic Automation','Catch-all for unspecified automation tools',        true);--> statement-breakpoint
INSERT INTO "step_categories" ("id", "label", "description") VALUES
  ('infrastructure',    'Infrastructure',    'Server setup, hosting, domain, environment configuration'),
  ('tooling',           'Tooling',           'Software, APIs, frameworks, and dev tools selection'),
  ('market_research',   'Market Research',   'Competitor analysis, audience research, niche validation'),
  ('audience_building', 'Audience Building', 'Growing followers, subscribers, community members'),
  ('content_creation',  'Content Creation',  'Producing posts, videos, articles, creative assets'),
  ('lead_generation',   'Lead Generation',   'Finding and capturing potential customer contacts'),
  ('outreach',          'Outreach',          'Cold email, DMs, calls, partnership pitches'),
  ('conversion',        'Conversion',        'Turning leads into paying customers'),
  ('pricing',           'Pricing',           'Pricing strategy, packaging, tiers, discounts'),
  ('fulfillment',       'Fulfillment',       'Delivering the product or service after sale'),
  ('distribution',      'Distribution',      'Channels for getting the product to customers'),
  ('retention',         'Retention',         'Keeping customers, reducing churn, repeat purchases'),
  ('analytics',         'Analytics',         'Tracking metrics, dashboards, performance measurement'),
  ('operations',        'Operations',        'Day-to-day business processes, hiring, legal, admin'),
  ('other',             'Other',             'Does not fit any defined category');--> statement-breakpoint
INSERT INTO "rate_limits" ("source", "max_submissions", "window_seconds") VALUES
  ('human',      10, 3600),
  ('automation', 50, 3600);