CREATE TYPE "public"."gap_impact" AS ENUM('blocking', 'degraded', 'cosmetic');--> statement-breakpoint
CREATE TYPE "public"."gap_recommendation" AS ENUM('seek_elsewhere', 'treat_as_incomplete', 'safe_to_skip');--> statement-breakpoint
CREATE TYPE "public"."gap_type" AS ENUM('assumption', 'open_question', 'withheld');--> statement-breakpoint
CREATE TYPE "public"."withheld_type" AS ENUM('verbal_withhold', 'visual_redaction', 'undemonstrated_claim', 'pointer_to_paid');--> statement-breakpoint
ALTER TABLE "gaps" ADD COLUMN "gap_type" "gap_type" DEFAULT 'open_question' NOT NULL;--> statement-breakpoint
ALTER TABLE "gaps" ADD COLUMN "withheld_types" "withheld_type"[];--> statement-breakpoint
ALTER TABLE "gaps" ADD COLUMN "impact" "gap_impact";--> statement-breakpoint
ALTER TABLE "gaps" ADD COLUMN "recommendation" "gap_recommendation";--> statement-breakpoint
ALTER TABLE "gaps" ADD COLUMN "evidence_quote" text;--> statement-breakpoint
ALTER TABLE "gaps" ADD COLUMN "evidence_timestamp" text;--> statement-breakpoint
ALTER TABLE "process_steps" ADD COLUMN "citation_verified" boolean;--> statement-breakpoint
ALTER TABLE "process_steps" ADD COLUMN "citation_match_score" numeric(3, 2);--> statement-breakpoint
ALTER TABLE "process_steps" ADD COLUMN "citation_matched_line" text;--> statement-breakpoint
ALTER TABLE "process_steps" ADD COLUMN "citation_verified_at" timestamp with time zone;--> statement-breakpoint
CREATE INDEX "idx_gaps_gap_type" ON "gaps" USING btree ("gap_type");--> statement-breakpoint
ALTER TABLE "gaps" ADD CONSTRAINT "gap_evidence_quote_length" CHECK (char_length("gaps"."evidence_quote") <= 500);--> statement-breakpoint
ALTER TABLE "gaps" ADD CONSTRAINT "gap_withheld_types_only_for_withheld" CHECK ("gaps"."gap_type" = 'withheld' OR "gaps"."withheld_types" IS NULL);