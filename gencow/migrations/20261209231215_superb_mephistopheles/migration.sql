CREATE TABLE "rag_index" (
	"source_key" text PRIMARY KEY,
	"faq_id" text,
	"version_id" text,
	"fingerprint" text NOT NULL,
	"model" text NOT NULL,
	"state" text NOT NULL,
	"vectors" jsonb NOT NULL,
	"error" text NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "rag_index_one_source" CHECK (("faq_id" IS NULL) <> ("version_id" IS NULL)),
	CONSTRAINT "rag_index_state_check" CHECK ("state" in ('ready', 'failed'))
);
--> statement-breakpoint
ALTER TABLE "rag_index" ADD CONSTRAINT "rag_index_faq_id_faqs_id_fkey" FOREIGN KEY ("faq_id") REFERENCES "faqs"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "rag_index" ADD CONSTRAINT "rag_index_version_id_document_versions_id_fkey" FOREIGN KEY ("version_id") REFERENCES "document_versions"("id") ON DELETE CASCADE;