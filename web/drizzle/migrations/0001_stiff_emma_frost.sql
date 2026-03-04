CREATE TYPE "public"."analyze_status" AS ENUM('pending', 'queued', 'processing', 'completed', 'failed');--> statement-breakpoint
CREATE TYPE "public"."gap_added_by" AS ENUM('agent_2', 'agent_7');--> statement-breakpoint
CREATE TYPE "public"."gap_researchability" AS ENUM('high', 'medium', 'low', 'experiment_only');--> statement-breakpoint
CREATE TYPE "public"."gap_status" AS ENUM('open', 'researched', 'partially_researched', 'resolved', 'unresolvable', 'requires_experimentation');--> statement-breakpoint
CREATE TABLE "gap_dependencies" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"gap_id" uuid NOT NULL,
	"depends_on_gap_id" uuid NOT NULL,
	CONSTRAINT "gap_dependencies_unique" UNIQUE("gap_id","depends_on_gap_id")
);
--> statement-breakpoint
CREATE TABLE "gap_reports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"idea_model_id" uuid NOT NULL,
	"framework_variant" text NOT NULL,
	"completeness_score" numeric(3, 2) NOT NULL,
	"iteration" integer DEFAULT 1 NOT NULL,
	"analysis_notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "completeness_score_range" CHECK ("gap_reports"."completeness_score" BETWEEN 0.0 AND 1.0)
);
--> statement-breakpoint
CREATE TABLE "gaps" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"gap_report_id" uuid NOT NULL,
	"stage" text NOT NULL,
	"description" text NOT NULL,
	"severity" integer NOT NULL,
	"researchability" "gap_researchability" NOT NULL,
	"status" "gap_status" DEFAULT 'open' NOT NULL,
	"added_by" "gap_added_by" DEFAULT 'agent_2' NOT NULL,
	"added_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "gap_severity_range" CHECK ("gaps"."severity" BETWEEN 1 AND 5),
	CONSTRAINT "gap_description_length" CHECK (char_length("gaps"."description") <= 500)
);
--> statement-breakpoint
ALTER TABLE "idea_models" ADD COLUMN "pipeline_stage" "pipeline_stage" DEFAULT 'ingest' NOT NULL;--> statement-breakpoint
ALTER TABLE "idea_models" ADD COLUMN "analyze_status" "analyze_status" DEFAULT 'pending' NOT NULL;--> statement-breakpoint
ALTER TABLE "idea_models" ADD COLUMN "analyze_started_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "idea_models" ADD COLUMN "analyze_worker_id" text;--> statement-breakpoint
ALTER TABLE "idea_models" ADD COLUMN "analyze_completed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "idea_models" ADD COLUMN "analyze_retry_count" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "idea_models" ADD COLUMN "analyze_status_reason" text;--> statement-breakpoint
ALTER TABLE "gap_dependencies" ADD CONSTRAINT "gap_dependencies_gap_id_gaps_id_fk" FOREIGN KEY ("gap_id") REFERENCES "public"."gaps"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gap_dependencies" ADD CONSTRAINT "gap_dependencies_depends_on_gap_id_gaps_id_fk" FOREIGN KEY ("depends_on_gap_id") REFERENCES "public"."gaps"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gap_reports" ADD CONSTRAINT "gap_reports_idea_model_id_idea_models_id_fk" FOREIGN KEY ("idea_model_id") REFERENCES "public"."idea_models"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gaps" ADD CONSTRAINT "gaps_gap_report_id_gap_reports_id_fk" FOREIGN KEY ("gap_report_id") REFERENCES "public"."gap_reports"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_gap_deps_gap" ON "gap_dependencies" USING btree ("gap_id");--> statement-breakpoint
CREATE INDEX "idx_gap_deps_depends_on" ON "gap_dependencies" USING btree ("depends_on_gap_id");--> statement-breakpoint
CREATE INDEX "idx_gap_reports_idea_model" ON "gap_reports" USING btree ("idea_model_id");--> statement-breakpoint
CREATE INDEX "idx_gaps_gap_report" ON "gaps" USING btree ("gap_report_id");--> statement-breakpoint
CREATE INDEX "idx_gaps_severity" ON "gaps" USING btree ("severity");--> statement-breakpoint
CREATE INDEX "idx_gaps_status" ON "gaps" USING btree ("status");--> statement-breakpoint
CREATE INDEX "idx_gaps_researchability" ON "gaps" USING btree ("researchability");--> statement-breakpoint
CREATE INDEX "idx_idea_models_analyze_status" ON "idea_models" USING btree ("analyze_status");--> statement-breakpoint
CREATE INDEX "idx_idea_models_pipeline_stage" ON "idea_models" USING btree ("pipeline_stage");