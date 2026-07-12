CREATE TYPE "public"."project_status" AS ENUM('active', 'paused', 'completed', 'abandoned');--> statement-breakpoint
CREATE TYPE "public"."revision_status" AS ENUM('draft', 'planned', 'pending_approval', 'approved', 'deployed', 'active', 'completed', 'superseded', 'failed');--> statement-breakpoint
ALTER TYPE "public"."gate_type" ADD VALUE 'revision_approval';--> statement-breakpoint
ALTER TYPE "public"."pipeline_stage" ADD VALUE 'plan_revision' BEFORE 'execute';--> statement-breakpoint
ALTER TYPE "public"."submission_status" ADD VALUE 'planning' BEFORE 'executing';--> statement-breakpoint
CREATE TABLE "projects" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"submission_id" uuid NOT NULL,
	"name" text NOT NULL,
	"status" "project_status" DEFAULT 'active' NOT NULL,
	"current_revision_id" uuid,
	"iteration_count" integer DEFAULT 0 NOT NULL,
	"cumulative_spend_usd" numeric(10, 2) DEFAULT '0',
	"budget_cap_usd" numeric(10, 2),
	"time_budget_days" integer,
	"max_iterations" integer DEFAULT 10 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "revisions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"playbook_id" uuid NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"parent_revision_id" uuid,
	"workflow_json" jsonb,
	"n8n_workflow_id" text,
	"status" "revision_status" DEFAULT 'draft' NOT NULL,
	"automation_assessment" jsonb,
	"change_summary" text,
	"estimated_cost_usd" numeric(10, 2),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deployed_at" timestamp with time zone,
	"completed_at" timestamp with time zone,
	CONSTRAINT "revisions_project_version_unique" UNIQUE("project_id","version")
);
--> statement-breakpoint
CREATE TABLE "tool_registry" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tool_name" text NOT NULL,
	"n8n_node_type" text NOT NULL,
	"capabilities" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"credential_key" text,
	"description" text,
	"config_template" jsonb,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tool_registry_name_unique" UNIQUE("tool_name")
);
--> statement-breakpoint
ALTER TABLE "execution_logs" ADD COLUMN "revision_id" uuid;--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_submission_id_submissions_id_fk" FOREIGN KEY ("submission_id") REFERENCES "public"."submissions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "revisions" ADD CONSTRAINT "revisions_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "revisions" ADD CONSTRAINT "revisions_playbook_id_execution_playbooks_id_fk" FOREIGN KEY ("playbook_id") REFERENCES "public"."execution_playbooks"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_projects_submission" ON "projects" USING btree ("submission_id");--> statement-breakpoint
CREATE INDEX "idx_projects_status" ON "projects" USING btree ("status");--> statement-breakpoint
CREATE INDEX "idx_revisions_project" ON "revisions" USING btree ("project_id");--> statement-breakpoint
CREATE INDEX "idx_revisions_playbook" ON "revisions" USING btree ("playbook_id");--> statement-breakpoint
CREATE INDEX "idx_revisions_status" ON "revisions" USING btree ("status");--> statement-breakpoint
CREATE INDEX "idx_tool_registry_active" ON "tool_registry" USING btree ("active");--> statement-breakpoint
ALTER TABLE "execution_logs" ADD CONSTRAINT "execution_logs_revision_id_revisions_id_fk" FOREIGN KEY ("revision_id") REFERENCES "public"."revisions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
