CREATE TYPE "public"."action_result" AS ENUM('success', 'partial', 'failed', 'skipped', 'blocked');--> statement-breakpoint
CREATE TYPE "public"."automation_tier" AS ENUM('full', 'semi', 'manual');--> statement-breakpoint
CREATE TYPE "public"."conflict_resolution" AS ENUM('a_b_test', 'context_dependent', 'unresolved');--> statement-breakpoint
CREATE TYPE "public"."coverage_level" AS ENUM('full', 'partial', 'tangential', 'none');--> statement-breakpoint
CREATE TYPE "public"."data_handling" AS ENUM('none', 'public_only', 'pii_involved');--> statement-breakpoint
CREATE TYPE "public"."diagnosis_classification" AS ENUM('working', 'partial', 'not_working', 'insufficient_data');--> statement-breakpoint
CREATE TYPE "public"."diagnosis_recommendation" AS ENUM('tweak', 'pivot', 'research', 'abandon');--> statement-breakpoint
CREATE TYPE "public"."execution_status" AS ENUM('pending', 'running', 'completed', 'failed', 'blocked', 'cancelled');--> statement-breakpoint
CREATE TYPE "public"."experiment_status" AS ENUM('running', 'completed', 'inconclusive');--> statement-breakpoint
CREATE TYPE "public"."gate_status" AS ENUM('pending', 'approved', 'rejected', 'modified', 'expired');--> statement-breakpoint
CREATE TYPE "public"."gate_type" AS ENUM('playbook_approval', 'budget_authorization', 'iteration_continuation', 'abandon_confirmation', 'threshold_extension');--> statement-breakpoint
CREATE TYPE "public"."playbook_status" AS ENUM('draft', 'pending_approval', 'approved', 'rejected', 'superseded');--> statement-breakpoint
CREATE TYPE "public"."trend_direction" AS ENUM('up', 'flat', 'down', 'insufficient_data');--> statement-breakpoint
ALTER TYPE "public"."submission_status" ADD VALUE 'researched';--> statement-breakpoint
ALTER TYPE "public"."submission_status" ADD VALUE 'synthesized';--> statement-breakpoint
ALTER TYPE "public"."submission_status" ADD VALUE 'executing';--> statement-breakpoint
ALTER TYPE "public"."submission_status" ADD VALUE 'monitoring';--> statement-breakpoint
ALTER TYPE "public"."submission_status" ADD VALUE 'diagnosed';--> statement-breakpoint
ALTER TYPE "public"."submission_status" ADD VALUE 'succeeded';--> statement-breakpoint
ALTER TYPE "public"."submission_status" ADD VALUE 'abandoned';--> statement-breakpoint
CREATE TABLE "approval_gates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"submission_id" uuid NOT NULL,
	"gate_type" "gate_type" NOT NULL,
	"payload" jsonb NOT NULL,
	"status" "gate_status" DEFAULT 'pending',
	"responded_at" timestamp with time zone,
	"response" jsonb,
	"responded_by" text,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "budget_authorizations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"playbook_id" uuid NOT NULL,
	"step_id" uuid,
	"requested_amount_usd" numeric(10, 2) NOT NULL,
	"authorized" boolean,
	"authorized_by" text,
	"actual_spend_usd" numeric(10, 2),
	"requested_at" timestamp with time zone DEFAULT now() NOT NULL,
	"responded_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "change_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"diagnosis_id" uuid NOT NULL,
	"changes" jsonb NOT NULL,
	"status" text DEFAULT 'pending',
	"approved_by" text,
	"responded_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "diagnosis_reports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"performance_report_id" uuid NOT NULL,
	"submission_id" uuid NOT NULL,
	"iteration_number" integer NOT NULL,
	"classification" "diagnosis_classification" NOT NULL,
	"regression_detected" boolean DEFAULT false,
	"regression_vs_iteration" integer,
	"recommendation" "diagnosis_recommendation" NOT NULL,
	"abandon_criteria_triggered" text,
	"is_final" boolean DEFAULT false,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "execution_actions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"execution_log_id" uuid NOT NULL,
	"step_id" uuid,
	"timestamp" timestamp with time zone DEFAULT now() NOT NULL,
	"action_taken" text NOT NULL,
	"parameters" jsonb,
	"artifacts" jsonb,
	"result" "action_result" NOT NULL,
	"error_detail" text,
	"cost_usd" numeric(10, 2) DEFAULT '0',
	"duration_seconds" integer,
	"pii_handled" boolean DEFAULT false,
	"budget_authorization_id" uuid
);
--> statement-breakpoint
CREATE TABLE "execution_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"playbook_id" uuid NOT NULL,
	"iteration_number" integer DEFAULT 1 NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"completed_at" timestamp with time zone,
	"total_spend_usd" numeric(10, 2) DEFAULT '0',
	"cumulative_spend_usd" numeric(10, 2) DEFAULT '0',
	"status" "execution_status" DEFAULT 'pending'
);
--> statement-breakpoint
CREATE TABLE "execution_playbooks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"submission_id" uuid,
	"experiment_id" uuid,
	"variant_label" text,
	"variant_diff" text,
	"version" integer DEFAULT 1 NOT NULL,
	"previous_version_id" uuid,
	"change_summary" text,
	"mvt" jsonb,
	"budget_cap_usd" numeric(10, 2),
	"time_budget_days" integer,
	"abandon_criteria" jsonb,
	"status" "playbook_status" DEFAULT 'draft',
	"approved_at" timestamp with time zone,
	"approved_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "gap_addendums" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"diagnosis_id" uuid NOT NULL,
	"gaps" jsonb NOT NULL,
	"status" text DEFAULT 'pending',
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "hypotheses" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"diagnosis_id" uuid NOT NULL,
	"description" text NOT NULL,
	"confidence" numeric(3, 2) NOT NULL,
	"test_cost_usd" numeric(10, 2),
	"test_time_hours" numeric(6, 2),
	"evidence_for" jsonb DEFAULT '[]'::jsonb,
	"evidence_against" jsonb DEFAULT '[]'::jsonb,
	CONSTRAINT "hyp_confidence_range" CHECK ("hypotheses"."confidence" BETWEEN 0.0 AND 1.0)
);
--> statement-breakpoint
CREATE TABLE "idea_iterations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"submission_id" uuid NOT NULL,
	"iteration_number" integer NOT NULL,
	"state" text NOT NULL,
	"entered_at" timestamp with time zone DEFAULT now() NOT NULL,
	"exited_at" timestamp with time zone,
	"trigger" text NOT NULL,
	"metadata" jsonb
);
--> statement-breakpoint
CREATE TABLE "performance_metrics" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"report_id" uuid NOT NULL,
	"metric_name" text NOT NULL,
	"value" numeric NOT NULL,
	"expected_value" numeric,
	"unit" text NOT NULL,
	"sample_size" integer DEFAULT 0,
	"statistically_significant" boolean DEFAULT false
);
--> statement-breakpoint
CREATE TABLE "performance_reports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"execution_log_id" uuid NOT NULL,
	"observation_window" jsonb,
	"data_completeness" text DEFAULT 'minimal',
	"classification" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "playbook_experiments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"submission_id" uuid,
	"iteration_number" integer NOT NULL,
	"test_variable" text NOT NULL,
	"hypothesis" text,
	"status" "experiment_status" DEFAULT 'running',
	"winner_playbook_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "playbook_steps" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"playbook_id" uuid NOT NULL,
	"step_number" integer NOT NULL,
	"action" text NOT NULL,
	"tools_required" jsonb DEFAULT '[]'::jsonb,
	"automation_tier" "automation_tier" DEFAULT 'manual',
	"success_criteria" text,
	"estimated_cost_usd" numeric(10, 2) DEFAULT '0',
	"estimated_hours" numeric(6, 2),
	"fallback" text,
	"dependencies" jsonb DEFAULT '[]'::jsonb,
	"data_handling" "data_handling" DEFAULT 'none',
	CONSTRAINT "playbook_steps_playbook_step_unique" UNIQUE("playbook_id","step_number"),
	CONSTRAINT "pbs_step_number_positive" CHECK ("playbook_steps"."step_number" >= 1)
);
--> statement-breakpoint
--> statement-breakpoint
-- processing_limits already exists from prior migration
CREATE TABLE "qualitative_signals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"report_id" uuid NOT NULL,
	"source" text NOT NULL,
	"content" text NOT NULL,
	"sentiment" text NOT NULL,
	"objection_type" text
);
--> statement-breakpoint
CREATE TABLE "research_dossiers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"gap_id" uuid NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"time_spent_seconds" integer,
	"synthesis_notes" text,
	"overall_coverage" "coverage_level",
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "rd_synthesis_notes_length" CHECK ("research_dossiers"."synthesis_notes" IS NULL OR char_length("research_dossiers"."synthesis_notes") <= 2000)
);
--> statement-breakpoint
CREATE TABLE "research_sources" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"dossier_id" uuid NOT NULL,
	"url" text NOT NULL,
	"creator" text,
	"platform" text NOT NULL,
	"relevant_excerpt" text,
	"credibility_score" numeric(3, 2),
	"credibility_breakdown" jsonb,
	"gap_coverage" "coverage_level",
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "rs_credibility_score_range" CHECK ("research_sources"."credibility_score" IS NULL OR "research_sources"."credibility_score" BETWEEN 0.0 AND 1.0),
	CONSTRAINT "rs_relevant_excerpt_length" CHECK ("research_sources"."relevant_excerpt" IS NULL OR char_length("research_sources"."relevant_excerpt") <= 1000)
);
--> statement-breakpoint
CREATE TABLE "slow_burn_indicators" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"report_id" uuid NOT NULL,
	"indicator_name" text NOT NULL,
	"current_value" numeric NOT NULL,
	"previous_value" numeric,
	"trend" "trend_direction" DEFAULT 'insufficient_data'
);
--> statement-breakpoint
CREATE TABLE "source_conflicts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"dossier_id" uuid NOT NULL,
	"source_a_id" uuid NOT NULL,
	"source_b_id" uuid NOT NULL,
	"description" text NOT NULL,
	"resolution" "conflict_resolution"
);
--> statement-breakpoint
ALTER TABLE "approval_gates" ADD CONSTRAINT "approval_gates_submission_id_submissions_id_fk" FOREIGN KEY ("submission_id") REFERENCES "public"."submissions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "budget_authorizations" ADD CONSTRAINT "budget_authorizations_playbook_id_execution_playbooks_id_fk" FOREIGN KEY ("playbook_id") REFERENCES "public"."execution_playbooks"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "budget_authorizations" ADD CONSTRAINT "budget_authorizations_step_id_playbook_steps_id_fk" FOREIGN KEY ("step_id") REFERENCES "public"."playbook_steps"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "change_requests" ADD CONSTRAINT "change_requests_diagnosis_id_diagnosis_reports_id_fk" FOREIGN KEY ("diagnosis_id") REFERENCES "public"."diagnosis_reports"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "diagnosis_reports" ADD CONSTRAINT "diagnosis_reports_performance_report_id_performance_reports_id_fk" FOREIGN KEY ("performance_report_id") REFERENCES "public"."performance_reports"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "diagnosis_reports" ADD CONSTRAINT "diagnosis_reports_submission_id_submissions_id_fk" FOREIGN KEY ("submission_id") REFERENCES "public"."submissions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "execution_actions" ADD CONSTRAINT "execution_actions_execution_log_id_execution_logs_id_fk" FOREIGN KEY ("execution_log_id") REFERENCES "public"."execution_logs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "execution_actions" ADD CONSTRAINT "execution_actions_step_id_playbook_steps_id_fk" FOREIGN KEY ("step_id") REFERENCES "public"."playbook_steps"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "execution_actions" ADD CONSTRAINT "execution_actions_budget_authorization_id_budget_authorizations_id_fk" FOREIGN KEY ("budget_authorization_id") REFERENCES "public"."budget_authorizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "execution_logs" ADD CONSTRAINT "execution_logs_playbook_id_execution_playbooks_id_fk" FOREIGN KEY ("playbook_id") REFERENCES "public"."execution_playbooks"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "execution_playbooks" ADD CONSTRAINT "execution_playbooks_submission_id_submissions_id_fk" FOREIGN KEY ("submission_id") REFERENCES "public"."submissions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "execution_playbooks" ADD CONSTRAINT "execution_playbooks_experiment_id_playbook_experiments_id_fk" FOREIGN KEY ("experiment_id") REFERENCES "public"."playbook_experiments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gap_addendums" ADD CONSTRAINT "gap_addendums_diagnosis_id_diagnosis_reports_id_fk" FOREIGN KEY ("diagnosis_id") REFERENCES "public"."diagnosis_reports"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hypotheses" ADD CONSTRAINT "hypotheses_diagnosis_id_diagnosis_reports_id_fk" FOREIGN KEY ("diagnosis_id") REFERENCES "public"."diagnosis_reports"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "idea_iterations" ADD CONSTRAINT "idea_iterations_submission_id_submissions_id_fk" FOREIGN KEY ("submission_id") REFERENCES "public"."submissions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "performance_metrics" ADD CONSTRAINT "performance_metrics_report_id_performance_reports_id_fk" FOREIGN KEY ("report_id") REFERENCES "public"."performance_reports"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "performance_reports" ADD CONSTRAINT "performance_reports_execution_log_id_execution_logs_id_fk" FOREIGN KEY ("execution_log_id") REFERENCES "public"."execution_logs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "playbook_experiments" ADD CONSTRAINT "playbook_experiments_submission_id_submissions_id_fk" FOREIGN KEY ("submission_id") REFERENCES "public"."submissions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "playbook_steps" ADD CONSTRAINT "playbook_steps_playbook_id_execution_playbooks_id_fk" FOREIGN KEY ("playbook_id") REFERENCES "public"."execution_playbooks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "qualitative_signals" ADD CONSTRAINT "qualitative_signals_report_id_performance_reports_id_fk" FOREIGN KEY ("report_id") REFERENCES "public"."performance_reports"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "research_dossiers" ADD CONSTRAINT "research_dossiers_gap_id_gaps_id_fk" FOREIGN KEY ("gap_id") REFERENCES "public"."gaps"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "research_sources" ADD CONSTRAINT "research_sources_dossier_id_research_dossiers_id_fk" FOREIGN KEY ("dossier_id") REFERENCES "public"."research_dossiers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "slow_burn_indicators" ADD CONSTRAINT "slow_burn_indicators_report_id_performance_reports_id_fk" FOREIGN KEY ("report_id") REFERENCES "public"."performance_reports"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "source_conflicts" ADD CONSTRAINT "source_conflicts_dossier_id_research_dossiers_id_fk" FOREIGN KEY ("dossier_id") REFERENCES "public"."research_dossiers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "source_conflicts" ADD CONSTRAINT "source_conflicts_source_a_id_research_sources_id_fk" FOREIGN KEY ("source_a_id") REFERENCES "public"."research_sources"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "source_conflicts" ADD CONSTRAINT "source_conflicts_source_b_id_research_sources_id_fk" FOREIGN KEY ("source_b_id") REFERENCES "public"."research_sources"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_approval_gates_submission" ON "approval_gates" USING btree ("submission_id");--> statement-breakpoint
CREATE INDEX "idx_approval_gates_status" ON "approval_gates" USING btree ("status");--> statement-breakpoint
CREATE INDEX "idx_approval_gates_expires_at" ON "approval_gates" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "idx_budget_authorizations_playbook" ON "budget_authorizations" USING btree ("playbook_id");--> statement-breakpoint
CREATE INDEX "idx_change_requests_diagnosis" ON "change_requests" USING btree ("diagnosis_id");--> statement-breakpoint
CREATE INDEX "idx_diagnosis_reports_submission" ON "diagnosis_reports" USING btree ("submission_id");--> statement-breakpoint
CREATE INDEX "idx_diagnosis_reports_performance_report" ON "diagnosis_reports" USING btree ("performance_report_id");--> statement-breakpoint
CREATE INDEX "idx_execution_actions_log" ON "execution_actions" USING btree ("execution_log_id");--> statement-breakpoint
CREATE INDEX "idx_execution_actions_step" ON "execution_actions" USING btree ("step_id");--> statement-breakpoint
CREATE INDEX "idx_execution_logs_playbook" ON "execution_logs" USING btree ("playbook_id");--> statement-breakpoint
CREATE INDEX "idx_execution_logs_status" ON "execution_logs" USING btree ("status");--> statement-breakpoint
CREATE INDEX "idx_execution_playbooks_submission" ON "execution_playbooks" USING btree ("submission_id");--> statement-breakpoint
CREATE INDEX "idx_execution_playbooks_experiment" ON "execution_playbooks" USING btree ("experiment_id");--> statement-breakpoint
CREATE INDEX "idx_execution_playbooks_status" ON "execution_playbooks" USING btree ("status");--> statement-breakpoint
CREATE INDEX "idx_gap_addendums_diagnosis" ON "gap_addendums" USING btree ("diagnosis_id");--> statement-breakpoint
CREATE INDEX "idx_hypotheses_diagnosis" ON "hypotheses" USING btree ("diagnosis_id");--> statement-breakpoint
CREATE INDEX "idx_idea_iterations_submission" ON "idea_iterations" USING btree ("submission_id");--> statement-breakpoint
CREATE INDEX "idx_idea_iterations_state" ON "idea_iterations" USING btree ("state");--> statement-breakpoint
CREATE INDEX "idx_performance_metrics_report" ON "performance_metrics" USING btree ("report_id");--> statement-breakpoint
CREATE INDEX "idx_performance_reports_execution_log" ON "performance_reports" USING btree ("execution_log_id");--> statement-breakpoint
CREATE INDEX "idx_playbook_experiments_submission" ON "playbook_experiments" USING btree ("submission_id");--> statement-breakpoint
CREATE INDEX "idx_playbook_steps_playbook" ON "playbook_steps" USING btree ("playbook_id");--> statement-breakpoint
CREATE INDEX "idx_qualitative_signals_report" ON "qualitative_signals" USING btree ("report_id");--> statement-breakpoint
CREATE INDEX "idx_research_dossiers_gap" ON "research_dossiers" USING btree ("gap_id");--> statement-breakpoint
CREATE INDEX "idx_research_sources_dossier" ON "research_sources" USING btree ("dossier_id");--> statement-breakpoint
CREATE INDEX "idx_slow_burn_indicators_report" ON "slow_burn_indicators" USING btree ("report_id");--> statement-breakpoint
CREATE INDEX "idx_source_conflicts_dossier" ON "source_conflicts" USING btree ("dossier_id");