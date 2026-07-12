CREATE TABLE "workflow_artifacts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"spec_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"workflow_json" jsonb NOT NULL,
	"validation" jsonb,
	"prompt_used" text,
	"n8n_workflow_id" text,
	"imported_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workflow_artifacts_spec_version_unique" UNIQUE("spec_id","version")
);
--> statement-breakpoint
CREATE TABLE "workflow_specs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"library_process_id" uuid NOT NULL,
	"spec" jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" text,
	CONSTRAINT "workflow_specs_library_process_unique" UNIQUE("library_process_id")
);
--> statement-breakpoint
ALTER TABLE "workflow_artifacts" ADD CONSTRAINT "workflow_artifacts_spec_id_workflow_specs_id_fk" FOREIGN KEY ("spec_id") REFERENCES "public"."workflow_specs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workflow_specs" ADD CONSTRAINT "workflow_specs_library_process_id_library_processes_id_fk" FOREIGN KEY ("library_process_id") REFERENCES "public"."library_processes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_workflow_artifacts_spec" ON "workflow_artifacts" USING btree ("spec_id");