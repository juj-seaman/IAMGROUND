import { ownerRls } from "@gencow/core";
import { defineRelations } from "drizzle-orm";
import { boolean, check, date, integer, pgTable, primaryKey, text, timestamp, unique, uniqueIndex } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { account, authRelationsConfig, rateLimit, session, user, verification } from "./schema-auth";

// ─── 사용자 소유 데이터 ─────────────────────────────────
// 🔒 pgTable + ownerRls로 자동 데이터 격리 (PostgreSQL RLS)
//
// 예시:
//
// export const tasks = pgTable("tasks", {
//     id: serial("id").primaryKey(),
//     title: text("title").notNull(),
//     done: boolean("done").default(false),
//     userId: text("user_id").notNull().references(() => user.id, { onDelete: "cascade" }),
//     createdAt: timestamp("created_at").defaultNow(),
// }, (t) => ownerRls(t.userId));

export const relations = defineRelations({ user, session, account, verification, rateLimit }, (r) => ({
  ...authRelationsConfig(r),
}));

export const faqs = pgTable("faqs", {
    id: text("id").primaryKey(),
    category: text("category").notNull(),
    question: text("question").notNull(),
    questionKey: text("question_key").notNull().unique(),
    answer: text("answer").notNull(),
    department: text("department").notNull().default(""),
    reference: text("reference").notNull().default(""),
    phone: text("phone").notNull().default(""),
    remarks: text("remarks").notNull().default(""),
    aliases: text("aliases").array().notNull().default(sql`ARRAY[]::text[]`),
    status: text("status").$type<"draft" | "published" | "inactive" | "review">().notNull().default("draft"),
    revision: integer("revision").notNull().default(1),
    createdBy: text("created_by"),
    updatedBy: text("updated_by"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
    check("faqs_status_check", sql`${table.status} in ('draft', 'published', 'inactive', 'review')`),
]);

export const documents = pgTable("documents", {
    id: text("id").primaryKey(),
    title: text("title").notNull(),
    type: text("type").notNull(),
    documentNumber: text("document_number").notNull(),
    category: text("category").notNull(),
    department: text("department").notNull(),
    source: text("source").notNull(),
    location: text("location").notNull(),
    visibility: text("visibility").notNull(),
    remarks: text("remarks").notNull(),
    revision: integer("revision").notNull().default(1),
    createdBy: text("created_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
});

export const documentVersions = pgTable("document_versions", {
    id: text("id").primaryKey(),
    documentId: text("document_id").notNull().references(() => documents.id),
    label: text("label").notNull(),
    effectiveDate: date("effective_date").notNull(),
    method: text("method").$type<"file" | "manual" | "reference">().notNull(),
    textKind: text("text_kind").$type<"original" | "summary">().notNull(),
    body: text("body").notNull(),
    storageId: text("storage_id"),
    filename: text("filename"),
    fileHash: text("file_hash"),
    parsingStatus: text("parsing_status").$type<"ready" | "failed" | "reference">().notNull(),
    parsingError: text("parsing_error").notNull().default(""),
    current: boolean("current").notNull().default(false),
    createdBy: text("created_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, table => [
    unique("document_versions_label_unique").on(table.documentId, table.label),
    uniqueIndex("document_versions_one_current").on(table.documentId).where(sql`${table.current}`),
]);

export const faqDocuments = pgTable("faq_documents", {
    faqId: text("faq_id").notNull().references(() => faqs.id, { onDelete: "cascade" }),
    documentId: text("document_id").notNull().references(() => documents.id),
    section: text("section").notNull(),
    page: text("page").notNull(),
}, table => [primaryKey({ columns: [table.faqId, table.documentId] })]);
