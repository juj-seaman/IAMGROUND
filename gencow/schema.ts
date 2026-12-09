import { ownerRls } from "@gencow/core";
import { defineRelations } from "drizzle-orm";
import { check, integer, pgTable, text, timestamp } from "drizzle-orm/pg-core";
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
    status: text("status").$type<"draft" | "published" | "inactive">().notNull().default("draft"),
    revision: integer("revision").notNull().default(1),
    createdBy: text("created_by"),
    updatedBy: text("updated_by"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
    check("faqs_status_check", sql`${table.status} in ('draft', 'published', 'inactive')`),
]);
