CREATE TABLE "processing_limits" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"stage" "pipeline_stage" NOT NULL,
	"max_concurrent" integer DEFAULT 4 NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "processing_limits_stage_unique" UNIQUE("stage")
);--> statement-breakpoint
INSERT INTO "processing_limits" ("stage", "max_concurrent") VALUES
  ('ingest', 4);
