CREATE TABLE "contacts" (
	"id" text PRIMARY KEY,
	"department" text NOT NULL,
	"task" text NOT NULL,
	"task_key" text NOT NULL,
	"category" text NOT NULL,
	"assignee" text NOT NULL,
	"phone" text NOT NULL,
	"system" text NOT NULL,
	"visibility" text DEFAULT '내부' NOT NULL,
	"show_assignee" text DEFAULT '아니요' NOT NULL,
	"state" text DEFAULT '사용' NOT NULL,
	"remarks" text NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" text NOT NULL,
	"archived_at" timestamp with time zone,
	CONSTRAINT "contacts_visibility_check" CHECK ("visibility" in ('내부', '공개')),
	CONSTRAINT "contacts_assignee_check" CHECK ("show_assignee" in ('예', '아니요')),
	CONSTRAINT "contacts_state_check" CHECK ("state" in ('사용', '미사용'))
);
--> statement-breakpoint
ALTER TABLE "faqs" ADD COLUMN "contact_id" text;--> statement-breakpoint
CREATE UNIQUE INDEX "contacts_active_task_key" ON "contacts" ("task_key") WHERE "archived_at" IS NULL;--> statement-breakpoint
ALTER TABLE "faqs" ADD CONSTRAINT "faqs_contact_id_contacts_id_fkey" FOREIGN KEY ("contact_id") REFERENCES "contacts"("id");