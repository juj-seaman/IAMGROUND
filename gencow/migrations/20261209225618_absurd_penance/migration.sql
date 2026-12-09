CREATE TABLE "document_versions" (
	"id" text PRIMARY KEY,
	"document_id" text NOT NULL,
	"label" text NOT NULL,
	"effective_date" date NOT NULL,
	"method" text NOT NULL,
	"text_kind" text NOT NULL,
	"body" text NOT NULL,
	"storage_id" text,
	"filename" text,
	"file_hash" text,
	"parsing_status" text NOT NULL,
	"parsing_error" text DEFAULT '' NOT NULL,
	"current" boolean DEFAULT false NOT NULL,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "document_versions_label_unique" UNIQUE("document_id","label")
);
--> statement-breakpoint
CREATE TABLE "documents" (
	"id" text PRIMARY KEY,
	"title" text NOT NULL,
	"type" text NOT NULL,
	"document_number" text NOT NULL,
	"category" text NOT NULL,
	"department" text NOT NULL,
	"source" text NOT NULL,
	"location" text NOT NULL,
	"visibility" text NOT NULL,
	"remarks" text NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "faq_documents" (
	"faq_id" text,
	"document_id" text,
	"section" text NOT NULL,
	"page" text NOT NULL,
	CONSTRAINT "faq_documents_pkey" PRIMARY KEY("faq_id","document_id")
);
--> statement-breakpoint
CREATE UNIQUE INDEX "document_versions_one_current" ON "document_versions" ("document_id") WHERE "current";--> statement-breakpoint
ALTER TABLE "document_versions" ADD CONSTRAINT "document_versions_document_id_documents_id_fkey" FOREIGN KEY ("document_id") REFERENCES "documents"("id");--> statement-breakpoint
ALTER TABLE "faq_documents" ADD CONSTRAINT "faq_documents_faq_id_faqs_id_fkey" FOREIGN KEY ("faq_id") REFERENCES "faqs"("id") ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE "faq_documents" ADD CONSTRAINT "faq_documents_document_id_documents_id_fkey" FOREIGN KEY ("document_id") REFERENCES "documents"("id");--> statement-breakpoint
ALTER TABLE "faqs" DROP CONSTRAINT "faqs_status_check", ADD CONSTRAINT "faqs_status_check" CHECK ("status" in ('draft', 'published', 'inactive', 'review'));