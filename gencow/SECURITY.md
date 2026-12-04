# Gencow Security Guide

> This file is generated with the project starter.
> Use it as the default checklist for data isolation, AI access, and deployment safety.

---

## Schema Security - PostgreSQL RLS

[Row-Level Security (RLS)](https://www.postgresql.org/docs/current/ddl-rowsecurity.html) lets PostgreSQL filter which rows each database session can read or write. Gencow injects the signed-in user's session into `ctx.db`, so RLS policies declared in your schema apply automatically in procedures and `createCrud()` — no manual `.where(eq(...))` for basic isolation.

For the common case where rows belong to a single user, use `ownerRls()`. It is a preset built on `tableRls()` that matches the row's owner column to the signed-in user from the auth session.

```typescript
import { pgTable, serial, text } from "drizzle-orm/pg-core";
import { ownerRls } from "@gencow/core";
import { user } from "./schema-auth";

export const tasks = pgTable(
  "tasks",
  {
    id: serial("id").primaryKey(),
    title: text("title").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
  },
  (t) => ownerRls(t.userId),
);

export const categories = pgTable("categories", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
});
```

For multi-tenant or org-scoped data, use `tableRls()` directly. It composes PostgreSQL policies from session keys you map in `defineAuth.rls.mapSessionToContext` — for example matching each row's `organizationId` to the active organization in the session and combining role-based rules with column checks.

```typescript
import { pgTable, serial, text } from "drizzle-orm/pg-core";
import { tableRls, rlsContextKeys } from "@gencow/core";

type AppRls = { userId: string; organizationId: string; role: string };
const rls = rlsContextKeys<AppRls>();

export const projects = pgTable(
  "projects",
  {
    id: serial("id").primaryKey(),
    organizationId: text("organization_id").notNull(),
    ownerUserId: text("owner_user_id").notNull(),
    name: text("name").notNull(),
  },
  (t) => tableRls(t)
    .matchColumn(t.organizationId, rls("organizationId"))
    .matchColumn(t.ownerUserId, rls("userId"))
    .sessionAllow(rls("role"), { select: ["member", "admin"], update: ["admin"] })
    .build(),
);
```

Only include a `role` policy when the application defines that session field
and maps it through `defineAuth.rls.mapSessionToContext`.

RLS does not lock down a table — it filters which rows inside the table each session can see or change. Without an RLS policy, `ctx.db` queries can return and mutate all rows. Add `ownerRls` or `tableRls` on tables where callers should only touch a subset of rows.

### createCrud()

Prefer `createCrud()` for standard data surfaces because it combines auth, RLS, input validation, and realtime invalidation.

By default, every generated query and mutation requires authorization. Unauthenticated callers receive 401. To opt in to public access, pass `allowAnonymous: true` (this applies `.allowAnonymous()` to each generated procedure). Use only for non-sensitive data.

```typescript
import { createCrud } from "./runtime";
import { tasks } from "./schema";

export const { list, get, create, update, remove } = createCrud(tasks);

export const { list: filteredList } = createCrud(tasks, {
  allowedFilters: ["status", "category"],
});

// Public read/write surface — still subject to PostgreSQL RLS on ctx.db
export const { list: publicList } = createCrud(articles, { allowAnonymous: true });
```

`createCrud()` also accepts an `access` field for operation-level policies. These run at the start of each API call, before any database access. Prefer checks against identity or permission data already in the user's session so the gate stays fast; database lookups are allowed but add latency on every call.

| Key | Applies to |
|---|---|
| `read` | `list` and `get` |
| `create` | `create` |
| `update` | `update` |
| `remove` | `remove` |

Return `false` (or a promise that resolves to `false`) to reject with Forbidden before the handler touches the database.
For example, `read: () => true` allows any caller who passes the default auth gate; it does not enable anonymous access.

When the app configures a role on its authenticated user, bind that type when
creating procedure and CRUD builders. This example does not assume a role on
Gencow's default user identity:

```typescript
import {
  createCrudFactory,
  createGencowProcedureBuilders,
  type GencowAppUser,
  type GencowCtx,
} from "@gencow/core";
import type { GencowSchema } from "./generated/db-schema.gen";
import { tasks } from "./schema";

type AppUser = GencowAppUser<{ role: "member" | "admin" }>;
const procedure = createGencowProcedureBuilders<GencowSchema, AppUser>();
const createAppCrud = createCrudFactory(procedure);
const adminOnly = (ctx: GencowCtx<GencowSchema, AppUser>) =>
  ctx.auth.requireAuth().role === "admin";

export const { list, get, create, update, remove } = createAppCrud(tasks, {
  access: {
    read: () => true,
    create: adminOnly,
    update: adminOnly,
    remove: adminOnly,
  },
});
```

When a caller passes both the auth gate and any `access` policy, row filtering is handled the same way as for hand-written procedures: queries and mutations use `ctx.db`, so PostgreSQL RLS policies on the table still apply to returned and mutated rows.

`createCrud()` requires an `id` primary key such as `serial("id").primaryKey()` or `text("id").primaryKey()`.

## Database Access

Use the session-scoped `ctx.db` in application handlers so the table's RLS
policies apply to reads and writes. Define policies for every table that needs
owner or organization isolation; do not rely on the caller to remember a filter
in each query.

`ctx.unsafeDb`, raw SQL, and unsafe driver calls bypass the normal app-scoped
database boundary. Reserve them for reviewed privileged work; do not use them
to skip a failed migration or expose data from an anonymous route. Deploy audit
warns for these patterns in protected handlers and blocks unreviewed use in
anonymous handlers. A narrowly reviewed exception must state every field:

```typescript
// gencow-allow-unsafe-db reason: public aggregate scope: task count only owner: app-team test: task-count-audit
```

The exception comment is not an authorization mechanism. Keep the query's
returned data limited to the stated purpose and scope.

## Query Security

With RLS-enabled tables, procedure code does not need to duplicate `.where(eq(tasks.userId, user.id))` for basic owner filtering — PostgreSQL applies your schema policies when `ctx.db` runs the query.

By default, every `procedure.query` and `procedure.mutation` requires an authenticated caller. Unauthenticated requests receive 401 before the handler runs. To expose a public endpoint, add `.allowAnonymous()` to the builder chain.

```typescript
import { procedure } from "./runtime";
import { categories, tasks } from "./schema";

export const list = procedure.query.name("tasks.list").handler(async ({ context: ctx }) => {
  return ctx.db.select().from(tasks);
});

export const publicCategories = procedure.query
  .allowAnonymous()
  .name("categories.list")
  .handler(async ({ context: ctx }) => {
    return ctx.db.select().from(categories);
  });
```

Use `.input()` to validate the request at its position in the middleware chain; when declared before `.handler()`, it runs before the handler. `.output()` validates the returned value after the handler, at its declared middleware position. Any library that implements [Standard Schema v1](https://standardschema.dev/) works — for example Gencow's built-in `v` validator, [Zod](https://zod.dev/), Valibot, or ArkType. Procedure RPC reports schema validation failures as HTTP 400; an `httpRoute` output-validation failure is HTTP 500.

```typescript
import { z } from "zod";
import { procedure } from "./runtime";
import { tasks } from "./schema";

export const createTask = procedure.mutation
  .name("tasks.create")
  .input(
    z.object({
      title: z.string().min(1).max(200),
      priority: z.number().int().min(1).max(5),
    }),
  )
  .output(z.object({ id: z.number(), title: z.string() }))
  .handler(async ({ context: ctx, input }) => {
    const user = ctx.auth.requireAuth();
    const [row] = await ctx.db
      .insert(tasks)
      .values({ title: input.title, userId: user.id })
      .returning({ id: tasks.id, title: tasks.title });
    return row;
  });
```

Call `ctx.auth.requireAuth()` only when you need the signed-in user inside the handler (for example to stamp `userId` on an insert), not as a separate auth gate at the top of every handler.

## Storage Security

Storage objects are private by default. A bare `/api/storage/<id>` URL is
anonymous-readable only when the object visibility is `public`.

Use the right API for the file's audience:

| Use case | Pattern |
|---|---|
| Private user attachment preview | `await ctx.storage.createReadGrant(id, { ttlSeconds: 300, disposition: "inline" })` |
| Private user attachment download | `await ctx.storage.createReadGrant(id, { ttlSeconds: 300, disposition: "attachment" })` |
| Public website image/download | `await ctx.storage.store(file, { visibility: "public" })` then `ctx.storage.getPublicUrl(id)` |
| Server-side processing | `await ctx.storage.get(id)` |

Do not store private read grant URLs in long-lived database rows. Read grants expire quickly and are bearer URLs. Store the `storageId`, enforce product authorization through your app tables, and create a fresh read grant inside the query or mutation that returns the file to the browser.

Public visibility means anyone with the URL can read the object. It does not make file listing, upload, delete, or visibility changes public; those still require application authorization.

## Workflow Security

Read workflow state through the workflow API. If an app exposes a workflow run
to a user, require authorization and scope the lookup to that user or a valid
opaque access token. Never let a workflow name alone authorize access.

Framework-managed workflow tables and migration history are not app-owned data.
Do not put them in `schema.ts` or migrations, query or expose them from app
endpoints, or edit their rows. Keep the generated `!_gencow_*` table filter so
framework tables are excluded from migration generation.

## Migration Safety

Generate versioned SQL under `gencow/migrations/`, review it, and commit it
with the app changes. Never edit an applied migration or manually change
migration history. Keep framework-managed tables and history out of app schemas
and migrations; do not create, alter, expose, or delete them from app code. The
generated Drizzle config excludes framework-managed tables from migration
generation:

```typescript
tablesFilter: ["!_system_*", "!_gencow_*"]
```

`gencow db:check` checks the development target without generating
files or applying SQL; add `--prod` only for a deliberate production check.
It does not run migration SQL against a temporary PostgreSQL database and
cannot certify behavior on representative data, production locks, or resulting
data state. After review, `gencow db:push --existing-bundle` applies
committed migrations to the selected target. Test high-impact changes against
representative data and lock conditions before applying them to production.

## Cron / Long-Running Work Security

Crawlers, backfills, bulk imports, cleanup jobs, and AI fanout must not be exposed as anonymous public mutations. Use `procedure.internal` for scheduler-only cron actions, or create a separate user mutation with explicit auth and owner-scope checks.

- Put a batch limit on every cron or long-running action.
- Put an AI fanout budget on parallel LLM, embedding, and image calls.
- Avoid unbounded `Promise.all`, recursive loops, unlimited crawling, and thousands of rows loaded in one pass.
- Public mutations that start bulk writes, external API calls, or AI fanout require authentication, ownership checks, suitable rate limits, and the app's spend and credit limits.

## Dangerous Patterns

```typescript
ctx.unsafeDb.update(tasks).set({ done: true }); // may change rows outside this app user's scope

const session = ctx.auth.getSession();
ctx.db.insert(tasks).values({ userId: session?.user?.id }); // session may be null

export const crawl = procedure.internal
  .name("crawler.run")
  .handler(async ({ context: ctx }) => runCrawlerWithoutLimits(ctx)); // starts unbounded work
```

Use `ctx.auth.requireAuth()` when an unauthenticated caller must be rejected.
Put a batch limit on long-running work and avoid starting it from an anonymous
public mutation.

## Deploy Audit

`gencow deploy` scans for risky patterns.

| Pattern | Result |
|---|---|
| `ctx.unsafeDb` or raw SQL in protected handlers | Warning |
| Unaudited `ctx.unsafeDb` or raw SQL in public handlers | Deploy block |
| Public exposure of framework-owned tables | Deploy block |
| Direct client `fetch` calls to procedure RPC | Warning; use hooks instead |

## AI Security

Do not install OpenAI, Anthropic, or other provider SDKs directly in app code. Use only the generated wrapper:

```typescript
import { ai } from "./ai";

const reply = await ai.chat({
  model: "llm/balanced",
  messages,
});

const image = await ai.image.generate({
  model: "gpt-image-2",
  prompt: "A clean app icon",
});
```

Use the generated `./ai` interface for supported AI operations. Deployed calls
do not require an app-level provider key; keep local provider credentials in
`gencow/.env`, out of source control, and away from public procedures or browser
code. Do not install a provider SDK or call provider APIs directly to bypass
managed credentials, usage limits, or credit accounting.

### Model selection

Use an `llm/*` alias when you want a convenient default:

- `llm/economy` — low-cost default, classification, and extraction
- `llm/balanced` — general chat and agents
- `llm/quality` — complex reasoning
- `llm/code` — coding workloads

The generated `createGencowAI()` provider accepts these aliases in local direct
mode too. Deployed chat also accepts supported OpenAI model IDs as requested;
it does not silently substitute another model. Other providers require
identifiers they support.

Direct model identifiers may depend on provider availability and deprecation.
Deployed requests require an active price for the selected model and capability;
price admission occurs before provider work. Asynchronous speech operations can
still record a failed job when pricing is unavailable; use the returned stage,
code, state-change, and retryability fields to choose a safe next action. Each
request uses the price version selected for that request. Local direct calls use
`OPENAI_API_KEY` from `gencow/.env` and do not consume Gencow service credits.

## Search Security

When using `gencow add Search`, keep the starter's canonical searchable
columns: `corpus`, `visibility_scope`, and `owner_user_id`.

- Build private requests with `privateScope(ctx, corpus)` so the server binds
  the authenticated user's ID to the scope; don't accept a caller-supplied owner ID.
- Keep shared and public visibility scopes explicit in the app's authorization
  policy.
- Use the app's `ctx.search()`, `ctx.vectorSearch()`, and `ctx.hybridSearch()` APIs.
- Keep `visibility_scope`, `owner_user_id`, `corpus`, and result ACLs aligned
  with the table's RLS policy and grants.
- Use selective `tuning` overrides only. Do not expose provider or DB internals as app-level knobs.

## Grounded RAG Security

`rag.askGrounded()` and `reranker.answerGrounded()` return claims with
supporting evidence through `ctx.grounding.answer()`.

- Populate grounded corpora with the `documents.ingest.*` API before calling
  grounded-answer helpers. `rag.ingest()` populates the corpus used by
  `rag.retrieve()` and `rag.ask()`; it is not a substitute for that ingestion
  API.
- Do not attach full source text to answer payloads.
- Fix `corpus`, `visibility`, and `ownerUserId` scope at the initial request and do not broaden it during retries.
- Snippets should contain only the minimum excerpt required for citation.

## Document Conversion Security

Call `wf.services.document.convert()` from workflow code; do not call OCR
providers directly from ordinary procedures. `provider: "auto"` and
`mode: "force-ocr"` follow the configured document-conversion policy. Obtain
explicit permission before sending private corpus documents to an external
provider. Do not log source text, provider tokens, or secret headers.

## Optional starter features

```bash
gencow add AI     # chat, structured output, embeddings, image generation
gencow add sso    # Google SSO through Better Auth
gencow add RAG    # document ingestion and vector search
gencow add Memory # stateful agent memory
```
