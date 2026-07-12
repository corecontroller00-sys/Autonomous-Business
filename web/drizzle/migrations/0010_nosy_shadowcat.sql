CREATE TABLE "knowledge_collection_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"collection_id" uuid NOT NULL,
	"library_process_id" uuid NOT NULL,
	"added_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "knowledge_collection_items_collection_process_unique" UNIQUE("collection_id","library_process_id")
);
--> statement-breakpoint
CREATE TABLE "knowledge_collections" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "knowledge_collection_items" ADD CONSTRAINT "knowledge_collection_items_collection_id_knowledge_collections_id_fk" FOREIGN KEY ("collection_id") REFERENCES "public"."knowledge_collections"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "knowledge_collection_items" ADD CONSTRAINT "knowledge_collection_items_library_process_id_library_processes_id_fk" FOREIGN KEY ("library_process_id") REFERENCES "public"."library_processes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_knowledge_collection_items_collection" ON "knowledge_collection_items" USING btree ("collection_id");--> statement-breakpoint
CREATE INDEX "idx_knowledge_collection_items_process" ON "knowledge_collection_items" USING btree ("library_process_id");--> statement-breakpoint
CREATE UNIQUE INDEX "knowledge_collections_name_lower_unique" ON "knowledge_collections" USING btree (lower("name"));