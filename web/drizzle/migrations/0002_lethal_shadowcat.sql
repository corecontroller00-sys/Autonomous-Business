CREATE TABLE "common_mistakes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"process_id" uuid NOT NULL,
	"mistake" text NOT NULL,
	"consequence" text,
	"fix" text,
	"citation_quote" text
);
--> statement-breakpoint
CREATE TABLE "decision_frameworks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"process_id" uuid NOT NULL,
	"name" text NOT NULL,
	"description" text NOT NULL,
	"options" jsonb NOT NULL,
	"recommendation" text,
	"citation_quote" text
);
--> statement-breakpoint
CREATE TABLE "process_assumptions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"process_id" uuid NOT NULL,
	"statement" text NOT NULL,
	"risk_level" "risk_level" NOT NULL,
	"your_context" text
);
--> statement-breakpoint
CREATE TABLE "process_metrics" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"process_id" uuid NOT NULL,
	"metric_name" text NOT NULL,
	"value" text NOT NULL,
	"citation" text,
	"verified" boolean DEFAULT false NOT NULL,
	CONSTRAINT "process_metrics_process_metric_unique" UNIQUE("process_id","metric_name")
);
--> statement-breakpoint
CREATE TABLE "process_steps" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"process_id" uuid NOT NULL,
	"step_number" integer NOT NULL,
	"title" text NOT NULL,
	"instruction" text NOT NULL,
	"tips" jsonb,
	"gotchas" jsonb,
	"expected_duration" text,
	"citation_timestamp_start" text,
	"citation_timestamp_end" text,
	"citation_quote" text,
	"confidence" numeric(3, 2),
	CONSTRAINT "process_steps_process_step_unique" UNIQUE("process_id","step_number"),
	CONSTRAINT "ps_step_number_positive" CHECK ("process_steps"."step_number" >= 1),
	CONSTRAINT "ps_confidence_range" CHECK ("process_steps"."confidence" IS NULL OR "process_steps"."confidence" BETWEEN 0.0 AND 1.0)
);
--> statement-breakpoint
CREATE TABLE "process_tools" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"process_id" uuid NOT NULL,
	"tool_name" text NOT NULL,
	"purpose" text,
	"is_required" boolean DEFAULT false NOT NULL,
	"alternatives" jsonb,
	CONSTRAINT "process_tools_process_tool_unique" UNIQUE("process_id","tool_name")
);
--> statement-breakpoint
CREATE TABLE "processes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"submission_id" uuid NOT NULL,
	"process_number" integer NOT NULL,
	"total_processes_in_source" integer NOT NULL,
	"name" text NOT NULL,
	"category" text NOT NULL,
	"goal" text NOT NULL,
	"depth_score" numeric(3, 2) NOT NULL,
	"prerequisites" jsonb,
	"expected_outcome" text,
	"source_url" text,
	"source_creator" text,
	"source_published_date" date,
	"video_id" text,
	"source_type" "source_type" DEFAULT 'youtube_video' NOT NULL,
	"citation_timestamp_start" text,
	"citation_timestamp_end" text,
	"pipeline_stage" "pipeline_stage" DEFAULT 'ingest' NOT NULL,
	"analyze_status" "analyze_status" DEFAULT 'pending' NOT NULL,
	"analyze_started_at" timestamp with time zone,
	"analyze_worker_id" text,
	"analyze_completed_at" timestamp with time zone,
	"analyze_retry_count" integer DEFAULT 0 NOT NULL,
	"analyze_status_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "processes_submission_number_unique" UNIQUE("submission_id","process_number"),
	CONSTRAINT "depth_score_range" CHECK ("processes"."depth_score" BETWEEN 0.0 AND 1.0)
);
--> statement-breakpoint
CREATE TABLE "techniques" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"process_id" uuid NOT NULL,
	"name" text NOT NULL,
	"description" text NOT NULL,
	"implementation" text,
	"when_to_use" text,
	"when_not_to_use" text,
	"citation_timestamp_start" text,
	"citation_timestamp_end" text,
	"citation_quote" text
);
--> statement-breakpoint
ALTER TABLE "api_calls_log" ADD COLUMN "process_id" uuid;--> statement-breakpoint
ALTER TABLE "n8n_workflow_runs" ADD COLUMN "process_id" uuid;--> statement-breakpoint
ALTER TABLE "source_documents" ADD COLUMN "business_model_type" text;--> statement-breakpoint
ALTER TABLE "source_documents" ADD COLUMN "classification_confidence" numeric(3, 2);--> statement-breakpoint
ALTER TABLE "source_documents" ADD COLUMN "summary" text;--> statement-breakpoint
ALTER TABLE "source_documents" ADD COLUMN "category_tags" jsonb;--> statement-breakpoint
ALTER TABLE "source_documents" ADD COLUMN "time_sensitivity" time_sensitivity;--> statement-breakpoint
ALTER TABLE "source_documents" ADD COLUMN "market_window_deadline" date;--> statement-breakpoint
ALTER TABLE "common_mistakes" ADD CONSTRAINT "common_mistakes_process_id_processes_id_fk" FOREIGN KEY ("process_id") REFERENCES "public"."processes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "decision_frameworks" ADD CONSTRAINT "decision_frameworks_process_id_processes_id_fk" FOREIGN KEY ("process_id") REFERENCES "public"."processes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "process_assumptions" ADD CONSTRAINT "process_assumptions_process_id_processes_id_fk" FOREIGN KEY ("process_id") REFERENCES "public"."processes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "process_metrics" ADD CONSTRAINT "process_metrics_process_id_processes_id_fk" FOREIGN KEY ("process_id") REFERENCES "public"."processes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "process_steps" ADD CONSTRAINT "process_steps_process_id_processes_id_fk" FOREIGN KEY ("process_id") REFERENCES "public"."processes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "process_tools" ADD CONSTRAINT "process_tools_process_id_processes_id_fk" FOREIGN KEY ("process_id") REFERENCES "public"."processes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "processes" ADD CONSTRAINT "processes_submission_id_submissions_id_fk" FOREIGN KEY ("submission_id") REFERENCES "public"."submissions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "processes" ADD CONSTRAINT "processes_category_step_categories_id_fk" FOREIGN KEY ("category") REFERENCES "public"."step_categories"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "techniques" ADD CONSTRAINT "techniques_process_id_processes_id_fk" FOREIGN KEY ("process_id") REFERENCES "public"."processes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_common_mistakes_process" ON "common_mistakes" USING btree ("process_id");--> statement-breakpoint
CREATE INDEX "idx_decision_frameworks_process" ON "decision_frameworks" USING btree ("process_id");--> statement-breakpoint
CREATE INDEX "idx_process_assumptions_process" ON "process_assumptions" USING btree ("process_id");--> statement-breakpoint
CREATE INDEX "idx_process_assumptions_risk" ON "process_assumptions" USING btree ("risk_level");--> statement-breakpoint
CREATE INDEX "idx_process_metrics_process" ON "process_metrics" USING btree ("process_id");--> statement-breakpoint
CREATE INDEX "idx_process_steps_process" ON "process_steps" USING btree ("process_id");--> statement-breakpoint
CREATE INDEX "idx_process_tools_process" ON "process_tools" USING btree ("process_id");--> statement-breakpoint
CREATE INDEX "idx_processes_submission" ON "processes" USING btree ("submission_id");--> statement-breakpoint
CREATE INDEX "idx_processes_category" ON "processes" USING btree ("category");--> statement-breakpoint
CREATE INDEX "idx_processes_depth_score" ON "processes" USING btree ("depth_score");--> statement-breakpoint
CREATE INDEX "idx_processes_analyze_status" ON "processes" USING btree ("analyze_status");--> statement-breakpoint
CREATE INDEX "idx_processes_pipeline_stage" ON "processes" USING btree ("pipeline_stage");--> statement-breakpoint
CREATE INDEX "idx_techniques_process" ON "techniques" USING btree ("process_id");--> statement-breakpoint
ALTER TABLE "api_calls_log" ADD CONSTRAINT "api_calls_log_process_id_processes_id_fk" FOREIGN KEY ("process_id") REFERENCES "public"."processes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "n8n_workflow_runs" ADD CONSTRAINT "n8n_workflow_runs_process_id_processes_id_fk" FOREIGN KEY ("process_id") REFERENCES "public"."processes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "source_documents" ADD CONSTRAINT "source_documents_business_model_type_business_model_types_id_fk" FOREIGN KEY ("business_model_type") REFERENCES "public"."business_model_types"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "source_documents" ADD CONSTRAINT "sd_classification_confidence_range" CHECK ("source_documents"."classification_confidence" IS NULL OR "source_documents"."classification_confidence" BETWEEN 0.0 AND 1.0);--> statement-breakpoint
ALTER TABLE "source_documents" ADD CONSTRAINT "sd_summary_length" CHECK ("source_documents"."summary" IS NULL OR char_length("source_documents"."summary") <= 500);