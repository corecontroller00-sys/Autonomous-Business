CREATE TYPE "public"."autonomy_level" AS ENUM('manual', 'semi', 'full');--> statement-breakpoint
CREATE TYPE "public"."retro_status" AS ENUM('new', 'acknowledged', 'dismissed');--> statement-breakpoint
CREATE TABLE "autonomy_policies" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"submission_id" uuid,
	"autonomy_level" "autonomy_level" DEFAULT 'manual' NOT NULL,
	"max_auto_iteration_cost_usd" numeric(10, 2) DEFAULT '50',
	"min_budget_remaining_usd" numeric(10, 2) DEFAULT '25',
	"max_auto_approvals_per_day" integer DEFAULT 10 NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "monitoring_schedules" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"submission_id" uuid NOT NULL,
	"execution_log_id" uuid NOT NULL,
	"interval_hours" integer DEFAULT 24 NOT NULL,
	"next_run_at" timestamp with time zone NOT NULL,
	"last_report_id" uuid,
	"observation_count" integer DEFAULT 0 NOT NULL,
	"max_observations" integer DEFAULT 10 NOT NULL,
	"diagnose_policy" text DEFAULT 'on_decline_or_final' NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "pipeline_health_snapshots" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"period_start" timestamp with time zone NOT NULL,
	"period_end" timestamp with time zone NOT NULL,
	"metrics" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "pipeline_retrospectives" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"period_start" timestamp with time zone NOT NULL,
	"period_end" timestamp with time zone NOT NULL,
	"summary" text,
	"suggestions" jsonb,
	"model_metadata" jsonb,
	"status" "retro_status" DEFAULT 'new' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "scheduler_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	"trigger" text DEFAULT 'n8n_schedule' NOT NULL,
	"tasks_run" jsonb,
	"errors" jsonb
);
--> statement-breakpoint
CREATE TABLE "system_settings" (
	"key" text PRIMARY KEY NOT NULL,
	"value" jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" text
);
--> statement-breakpoint
DROP INDEX "idx_diagnosis_reports_performance_report";--> statement-breakpoint
ALTER TABLE "performance_reports" ADD COLUMN "run_id" text;--> statement-breakpoint
ALTER TABLE "autonomy_policies" ADD CONSTRAINT "autonomy_policies_submission_id_submissions_id_fk" FOREIGN KEY ("submission_id") REFERENCES "public"."submissions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "monitoring_schedules" ADD CONSTRAINT "monitoring_schedules_submission_id_submissions_id_fk" FOREIGN KEY ("submission_id") REFERENCES "public"."submissions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "monitoring_schedules" ADD CONSTRAINT "monitoring_schedules_execution_log_id_execution_logs_id_fk" FOREIGN KEY ("execution_log_id") REFERENCES "public"."execution_logs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "monitoring_schedules" ADD CONSTRAINT "monitoring_schedules_last_report_id_performance_reports_id_fk" FOREIGN KEY ("last_report_id") REFERENCES "public"."performance_reports"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "idx_autonomy_policies_submission" ON "autonomy_policies" USING btree ("submission_id");--> statement-breakpoint
CREATE UNIQUE INDEX "idx_monitoring_schedules_execlog" ON "monitoring_schedules" USING btree ("execution_log_id");--> statement-breakpoint
CREATE INDEX "idx_monitoring_schedules_due" ON "monitoring_schedules" USING btree ("active","next_run_at");--> statement-breakpoint
CREATE INDEX "idx_health_snapshots_period" ON "pipeline_health_snapshots" USING btree ("period_end");--> statement-breakpoint
CREATE INDEX "idx_scheduler_runs_started" ON "scheduler_runs" USING btree ("started_at");--> statement-breakpoint
CREATE UNIQUE INDEX "idx_performance_reports_run_id" ON "performance_reports" USING btree ("run_id") WHERE run_id IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "idx_diagnosis_reports_performance_report" ON "diagnosis_reports" USING btree ("performance_report_id");--> statement-breakpoint
-- Seed: system settings defaults (kill switch off, cadence defaults)
INSERT INTO "system_settings" ("key", "value", "updated_by") VALUES
  ('autopilot_paused', 'false'::jsonb, 'migration'),
  ('default_autonomy_level', '"manual"'::jsonb, 'migration'),
  ('monitor_interval_hours_default', '24'::jsonb, 'migration')
ON CONFLICT ("key") DO NOTHING;--> statement-breakpoint
-- Seed: global autonomy policy row (submission_id NULL = default for all)
INSERT INTO "autonomy_policies" ("submission_id", "autonomy_level")
SELECT NULL, 'manual'
WHERE NOT EXISTS (SELECT 1 FROM "autonomy_policies" WHERE "submission_id" IS NULL);
