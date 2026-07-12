CREATE EXTENSION IF NOT EXISTS vector;--> statement-breakpoint
CREATE TYPE "public"."library_match_status" AS ENUM('suggested', 'accepted', 'rejected', 'applied');--> statement-breakpoint
CREATE TYPE "public"."library_process_status" AS ENUM('candidate', 'validated', 'proven', 'archived');--> statement-breakpoint
CREATE TYPE "public"."library_promoted_by" AS ENUM('human', 'auto', 'importer');--> statement-breakpoint
CREATE TYPE "public"."playbook_step_source" AS ENUM('source_video', 'library', 'research', 'synthesized');--> statement-breakpoint
ALTER TYPE "public"."gap_added_by" ADD VALUE 'importer';--> statement-breakpoint
ALTER TYPE "public"."gap_status" ADD VALUE 'resolved_by_library';--> statement-breakpoint
CREATE TABLE "business_functions" (
	"id" text PRIMARY KEY NOT NULL,
	"label" text NOT NULL,
	"description" text,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "gap_library_matches" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"gap_id" uuid NOT NULL,
	"library_process_id" uuid NOT NULL,
	"similarity" numeric(4, 3) NOT NULL,
	"rank" integer NOT NULL,
	"fit_score" numeric(3, 2),
	"fit_assessment" text,
	"fit_verdict" text,
	"status" "library_match_status" DEFAULT 'suggested' NOT NULL,
	"decided_by" text,
	"decided_at" timestamp with time zone,
	"applied_playbook_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "gap_library_matches_gap_process_unique" UNIQUE("gap_id","library_process_id")
);
--> statement-breakpoint
CREATE TABLE "library_processes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"source_process_id" uuid NOT NULL,
	"source_submission_id" uuid NOT NULL,
	"name" text NOT NULL,
	"summary" text,
	"category" text NOT NULL,
	"business_function" text NOT NULL,
	"goal" text NOT NULL,
	"expected_outcome" text,
	"prerequisites" jsonb,
	"content_snapshot" jsonb NOT NULL,
	"status" "library_process_status" DEFAULT 'candidate' NOT NULL,
	"depth_score" numeric(3, 2) NOT NULL,
	"citation_verification_rate" numeric(3, 2),
	"execution_evidence" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"times_suggested" integer DEFAULT 0 NOT NULL,
	"times_applied" integer DEFAULT 0 NOT NULL,
	"times_succeeded" integer DEFAULT 0 NOT NULL,
	"reusable_workflow_json" jsonb,
	"n8n_workflow_id" text,
	"embedding" vector(1024),
	"embedding_model" text,
	"embedded_at" timestamp with time zone,
	"promoted_by" "library_promoted_by" NOT NULL,
	"promoted_at" timestamp with time zone DEFAULT now() NOT NULL,
	"curator_notes" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "library_processes_source_process_unique" UNIQUE("source_process_id"),
	CONSTRAINT "lp_depth_score_range" CHECK ("library_processes"."depth_score" BETWEEN 0.0 AND 1.0)
);
--> statement-breakpoint
ALTER TABLE "gaps" ADD COLUMN "embedding" vector(1024);--> statement-breakpoint
ALTER TABLE "playbook_steps" ADD COLUMN "source_type" "playbook_step_source";--> statement-breakpoint
ALTER TABLE "playbook_steps" ADD COLUMN "library_process_id" uuid;--> statement-breakpoint
ALTER TABLE "gap_library_matches" ADD CONSTRAINT "gap_library_matches_gap_id_gaps_id_fk" FOREIGN KEY ("gap_id") REFERENCES "public"."gaps"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gap_library_matches" ADD CONSTRAINT "gap_library_matches_library_process_id_library_processes_id_fk" FOREIGN KEY ("library_process_id") REFERENCES "public"."library_processes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gap_library_matches" ADD CONSTRAINT "gap_library_matches_applied_playbook_id_execution_playbooks_id_fk" FOREIGN KEY ("applied_playbook_id") REFERENCES "public"."execution_playbooks"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "library_processes" ADD CONSTRAINT "library_processes_source_process_id_processes_id_fk" FOREIGN KEY ("source_process_id") REFERENCES "public"."processes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "library_processes" ADD CONSTRAINT "library_processes_source_submission_id_submissions_id_fk" FOREIGN KEY ("source_submission_id") REFERENCES "public"."submissions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "library_processes" ADD CONSTRAINT "library_processes_category_step_categories_id_fk" FOREIGN KEY ("category") REFERENCES "public"."step_categories"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "library_processes" ADD CONSTRAINT "library_processes_business_function_business_functions_id_fk" FOREIGN KEY ("business_function") REFERENCES "public"."business_functions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_gap_library_matches_gap" ON "gap_library_matches" USING btree ("gap_id");--> statement-breakpoint
CREATE INDEX "idx_gap_library_matches_process" ON "gap_library_matches" USING btree ("library_process_id");--> statement-breakpoint
CREATE INDEX "idx_gap_library_matches_status" ON "gap_library_matches" USING btree ("status");--> statement-breakpoint
CREATE INDEX "idx_library_business_function" ON "library_processes" USING btree ("business_function");--> statement-breakpoint
CREATE INDEX "idx_library_status" ON "library_processes" USING btree ("status");--> statement-breakpoint
CREATE INDEX "idx_library_embedding" ON "library_processes" USING hnsw ("embedding" vector_cosine_ops);--> statement-breakpoint
ALTER TABLE "playbook_steps" ADD CONSTRAINT "playbook_steps_library_process_id_library_processes_id_fk" FOREIGN KEY ("library_process_id") REFERENCES "public"."library_processes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
INSERT INTO "business_functions" ("id", "label", "description") VALUES
  ('product_development',    'Product Development',      'Building the product or service: infrastructure, tooling, development'),
  ('customer_acquisition',   'Customer Acquisition',     'Finding and converting customers: research, audience, leads, outreach, content, distribution'),
  ('monetization_pricing',   'Monetization & Pricing',   'Pricing strategy, revenue models, and monetization mechanics'),
  ('fulfillment_delivery',   'Fulfillment & Delivery',   'Delivering the product or service to customers'),
  ('retention_growth',       'Retention & Growth',       'Keeping customers: onboarding, churn reduction, expansion'),
  ('operations',             'Operations',               'Running the business: hiring, legal, admin, internal processes'),
  ('analytics_measurement',  'Analytics & Measurement',  'Tracking, metrics, and measurement of business performance'),
  ('other',                  'Other',                    'Processes that do not fit a specific business function')
ON CONFLICT ("id") DO NOTHING;--> statement-breakpoint
INSERT INTO "submission_sources" ("id", "label", "description", "requires_review") VALUES
  ('cowork_backfill', 'Cowork Backfill Import', 'One-time import of Cowork analysis packages', false)
ON CONFLICT ("id") DO NOTHING;