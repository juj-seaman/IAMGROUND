import { ownerRls } from "@gencow/core";
import { defineRelations } from "drizzle-orm";
import { pgTable, text, serial, timestamp, boolean } from "drizzle-orm/pg-core";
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
