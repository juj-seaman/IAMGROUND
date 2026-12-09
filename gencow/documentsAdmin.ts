import { v, type GencowCtx } from '@gencow/core';
import { and, asc, desc, eq, ilike, inArray, isNull, lte, ne, or, sql } from 'drizzle-orm';
import { createHash } from 'node:crypto';
import type { GencowSchema } from './generated/db-schema.gen';
import { DocumentInputError, maxDocumentSize, parseDocument, readDocumentFile } from './documentParser';
import { documentVersions, documents, faqDocuments, faqs, ragIndex } from './schema';
import { assertAdmin } from './storageAdmin';
import { procedure } from './runtime';

type Context = GencowCtx<GencowSchema>;
const metadataFields = {
  title: v.string(), type: v.string(), documentNumber: v.string(), category: v.string(),
  department: v.string(), source: v.string(), location: v.string(), visibility: v.string(), remarks: v.string(),
};
const metadataSchema = v.object(metadataFields);
export type DocumentMetadata = Record<keyof typeof metadataFields, string>;
type NewVersion = {
  metadata: DocumentMetadata; documentId?: string; revision?: number; label: string; effectiveDate: string;
  method: 'file' | 'manual' | 'reference'; textKind: 'original' | 'summary'; body: string;
};
const documentSchema = v.object({ ...metadataFields, id: v.string(), revision: v.number() });
const resultSchema = v.object({ ok: v.boolean(), message: v.string(), id: v.optional(v.string()) });
const active = isNull(documents.archivedAt);
const metadataKeys = Object.keys(metadataFields) as (keyof DocumentMetadata)[];

function metadata(input: DocumentMetadata): DocumentMetadata {
  const result = {} as DocumentMetadata;
  for (const key of metadataKeys) {
    const value = input?.[key];
    if (typeof value !== 'string' || value.length > 2000 || value.includes('\0')) throw new DocumentInputError('문서 등록 정보를 확인해 주세요.');
    result[key] = value.trim();
  }
  if (!result.title || !result.type || !['internal', 'public'].includes(result.visibility)) {
    throw new DocumentInputError('문서명, 유형, 공개 범위를 입력해 주세요.');
  }
  return result;
}

function authorized(context: Context) {
  const actor = context.auth.requireAuth();
  assertAdmin(actor.email);
  return actor.id;
}

function response(ok: boolean, message: string, id?: string) {
  return { ok, message, id };
}

function invalidate(context: Context) {
  for (const name of ['documents.list', 'documents.detail', 'documents.faqLinks', 'adminFaq.list', 'inquiries.catalog', 'inquiries.answer', 'rag.status']) {
    context.realtime.invalidate(name);
  }
}

function documentItem(row: typeof documents.$inferSelect) {
  return { ...metadata(row), id: row.id, revision: row.revision };
}

type Tx = Parameters<Parameters<Context['db']['transaction']>[0]>[0];
async function requestFaqReview(tx: Tx, id: string, actor: string) {
  const changed = await tx.update(faqs).set({ status: 'review', revision: sql`${faqs.revision} + 1`, updatedAt: new Date(), updatedBy: actor })
    .where(and(inArray(faqs.status, ['draft', 'published', 'review']),
      inArray(faqs.id, tx.select({ id: faqDocuments.faqId }).from(faqDocuments).where(eq(faqDocuments.documentId, id)))))
    .returning({ id: faqs.id });
  if (changed.length) await tx.delete(ragIndex).where(inArray(ragIndex.faqId, changed.map(faq => faq.id)));
}

async function clearDocumentIndex(tx: Tx, id: string) {
  await tx.delete(ragIndex).where(inArray(ragIndex.versionId,
    tx.select({ id: documentVersions.id }).from(documentVersions).where(eq(documentVersions.documentId, id))));
}

function today() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

export function documentEvidenceEligibility() {
  return and(active, eq(documentVersions.current, true), eq(documentVersions.parsingStatus, 'ready'),
    lte(documentVersions.effectiveDate, today()), ne(documentVersions.body, ''));
}

async function saveVersion(context: Context, input: NewVersion, file?: File) {
  const actor = authorized(context);
  let stored: string | undefined;
  let id: string;
  try {
    const info = metadata(input.metadata);
    const label = typeof input.label === 'string' ? input.label.trim() : '';
    const date = input.effectiveDate;
    if (typeof label !== 'string' || !label || label.length > 80 || label.includes('\0') ||
        typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
        Number.isNaN(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date) {
      throw new DocumentInputError('버전 이름과 올바른 시행일을 입력해 주세요.');
    }
    if (!['file', 'manual', 'reference'].includes(input.method) || Boolean(file) !== (input.method === 'file') ||
        !['original', 'summary'].includes(input.textKind) || typeof input.body !== 'string' ||
        input.body.length > 500_000 || input.body.includes('\0') ||
        (input.method === 'manual' && !input.body.trim()) ||
        (input.method === 'reference' && !info.documentNumber && !info.location && !info.source)) {
      throw new DocumentInputError('등록 방식에 맞는 원본, 본문 또는 참조 정보를 입력해 주세요.');
    }
    if (input.documentId !== undefined && (typeof input.documentId !== 'string' || !Number.isSafeInteger(input.revision))) {
      throw new DocumentInputError('문서를 다시 불러온 후 개정해 주세요.');
    }
    let parsing: Awaited<ReturnType<typeof parseDocument>> | { body: string; parsingStatus: 'reference'; parsingError: string } =
      input.method === 'manual'
        ? { body: input.body.trim(), parsingStatus: 'ready', parsingError: '' }
        : { body: '', parsingStatus: 'reference', parsingError: '' };
    let filename: string | undefined;
    let fileHash: string | undefined;
    if (file) {
      if (!file.size || file.size > maxDocumentSize) throw new DocumentInputError('파일당 10MB까지 등록할 수 있습니다.');
      filename = file.name.split(/[\\/]/).at(-1)?.replace(/[\u0000-\u001f]/g, '').slice(-240);
      if (!filename) throw new DocumentInputError('올바른 파일 이름이 필요합니다.');
      const bytes = new Uint8Array(await file.arrayBuffer());
      const format = readDocumentFile(bytes, filename);
      parsing = await parseDocument(bytes, format);
      fileHash = createHash('sha256').update(bytes).digest('hex');
      const type = format.extension === 'pdf' ? 'application/pdf' : 'application/octet-stream';
      stored = await context.storage.storeBuffer(Buffer.from(bytes), filename, type, { visibility: 'private' });
    }
    id = await context.db.transaction(async tx => {
      const id = input.documentId ?? crypto.randomUUID();
      if (input.documentId) {
        const [updated] = await tx.update(documents).set({ revision: sql`${documents.revision} + 1` })
          .where(and(eq(documents.id, id), active, eq(documents.revision, input.revision!))).returning({ id: documents.id });
        if (!updated) throw new DocumentInputError('문서가 이미 변경되었습니다. 다시 불러와 주세요.');
        await requestFaqReview(tx, id, actor);
      } else {
        await tx.insert(documents).values({ id, ...info, createdBy: actor });
      }
      const [version] = await tx.insert(documentVersions).values({
        id: crypto.randomUUID(), documentId: id, label, effectiveDate: date, method: input.method,
        textKind: input.method === 'manual' ? input.textKind : 'original', ...parsing,
        storageId: stored, filename, fileHash, createdBy: actor,
        current: !input.documentId && date <= today() && parsing.parsingStatus !== 'failed',
      }).onConflictDoNothing({ target: [documentVersions.documentId, documentVersions.label] }).returning({ id: documentVersions.id });
      if (!version) throw new DocumentInputError('같은 이름의 버전이 이미 있습니다.');
      return id;
    });
  } catch (error) {
    if (stored && error instanceof DocumentInputError) {
      // A known application rejection occurred inside the transaction.
      await context.storage.delete(stored);
    }
    if (error instanceof DocumentInputError) return response(false, error.message);
    throw error;
  }
  invalidate(context);
  return response(true, '문서를 등록했습니다.', id);
}

export const documentList = procedure.query.name('documents.list')
  .input(v.object({ search: v.string(), type: v.string(), page: v.number() }))
  .output(v.object({ items: v.array(documentSchema), types: v.array(v.string()), hasMore: v.boolean(),
    statuses: v.array(v.object({ id: v.string(), status: v.string() })) }))
  .handler(async ({ context, input }) => {
    authorized(context);
    const pattern = `%${input.search.trim().slice(0, 200).replace(/[\\%_]/g, '\\$&')}%`;
    const rows = await context.db.select().from(documents).where(and(active,
      input.type ? eq(documents.type, input.type) : undefined,
      or(ilike(documents.title, pattern), ilike(documents.documentNumber, pattern), ilike(documents.source, pattern))))
      .orderBy(desc(documents.createdAt), asc(documents.id)).limit(26).offset(Math.max(0, Math.min(10_000, Math.trunc(input.page))) * 25);
    const types = await context.db.selectDistinct({ type: documents.type }).from(documents).where(active).orderBy(asc(documents.type));
    const items = rows.slice(0, 25).map(documentItem);
    const statuses = items.length ? await context.db.selectDistinctOn([documentVersions.documentId], {
      id: documentVersions.documentId, status: documentVersions.parsingStatus,
    }).from(documentVersions).where(inArray(documentVersions.documentId, items.map(item => item.id)))
      .orderBy(asc(documentVersions.documentId), desc(documentVersions.createdAt), asc(documentVersions.id)) : [];
    return { items, statuses, types: types.map(item => item.type), hasMore: rows.length > 25 };
  });

export const documentDetail = procedure.query.name('documents.detail')
  .input(v.object({ id: v.string() }))
  .output(v.object({ document: v.optional(documentSchema), linkedFaqs: v.array(v.object({ id: v.string(), question: v.string() })), versions: v.array(v.object({
    id: v.string(), label: v.string(), effectiveDate: v.string(), method: v.string(), textKind: v.string(),
    body: v.string(), filename: v.optional(v.string()), parsingStatus: v.string(), parsingError: v.string(), current: v.boolean(),
  })) }))
  .handler(async ({ context, input }) => {
    authorized(context);
    const [doc] = await context.db.select().from(documents).where(and(eq(documents.id, input.id), active));
    if (!doc) return { document: undefined, versions: [], linkedFaqs: [] };
    const versions = await context.db.select().from(documentVersions).where(eq(documentVersions.documentId, doc.id))
      .orderBy(desc(documentVersions.createdAt));
    const linkedFaqs = await context.db.select({ id: faqs.id, question: faqs.question })
      .from(faqDocuments).innerJoin(faqs, eq(faqDocuments.faqId, faqs.id))
      .where(eq(faqDocuments.documentId, doc.id)).orderBy(asc(faqs.question));
    return { document: documentItem(doc), linkedFaqs, versions: versions.map(row => ({
      id: row.id, label: row.label, effectiveDate: row.effectiveDate, method: row.method, textKind: row.textKind,
      body: row.body, filename: row.filename ?? undefined, parsingStatus: row.parsingStatus, parsingError: row.parsingError, current: row.current,
    })) };
  });

export const documentSave = procedure.mutation.name('documents.save')
  .input(v.object({ metadata: metadataSchema, documentId: v.optional(v.string()), revision: v.optional(v.number()),
    label: v.string(), effectiveDate: v.string(), method: v.string(), textKind: v.string(), body: v.string() }))
  .output(resultSchema)
  .handler(({ context, input }) => saveVersion(context, input as NewVersion));

export const documentUpload = procedure.mutation.name('documents.upload')
  .input(v.object({ payload: v.string(), file: v.file() })).output(resultSchema)
  .handler(async ({ context, input }) => {
    authorized(context);
    if (!(input.file instanceof File) || input.payload.length > 20_000) return response(false, '파일과 문서 정보가 필요합니다.');
    let values: NewVersion;
    try {
      values = JSON.parse(input.payload);
      if (!values || typeof values !== 'object') throw new Error();
    } catch { return response(false, '문서 등록 정보를 읽을 수 없습니다.'); }
    return saveVersion(context, { ...values, method: 'file' }, input.file);
  });

export const documentEdit = procedure.mutation.name('documents.edit')
  .input(v.object({ id: v.string(), revision: v.number(), metadata: metadataSchema })).output(resultSchema)
  .handler(async ({ context, input }) => {
    authorized(context);
    try {
      const fields = metadata(input.metadata);
      const row = await context.db.transaction(async tx => {
        const [row] = await tx.update(documents).set({ ...fields, revision: input.revision + 1 })
          .where(and(eq(documents.id, input.id), active, eq(documents.revision, input.revision))).returning({ id: documents.id });
        if (row) await clearDocumentIndex(tx, row.id);
        return row;
      });
      if (!row) return response(false, '문서가 이미 변경되었습니다. 다시 불러와 주세요.');
      invalidate(context);
      return response(true, '문서 정보를 수정했습니다.', row.id);
    } catch (error) {
      if (error instanceof DocumentInputError) return response(false, error.message);
      throw error;
    }
  });

export const documentArchive = procedure.mutation.name('documents.archive')
  .input(v.object({ id: v.string(), revision: v.number() })).output(resultSchema)
  .handler(async ({ context, input }) => {
    const actor = authorized(context);
    const archived = await context.db.transaction(async tx => {
      const [row] = await tx.update(documents).set({ archivedAt: new Date(), revision: input.revision + 1 })
        .where(and(eq(documents.id, input.id), active, eq(documents.revision, input.revision))).returning({ id: documents.id });
      if (!row) return false;
      await clearDocumentIndex(tx, row.id);
      await requestFaqReview(tx, row.id, actor);
      await tx.delete(faqDocuments).where(eq(faqDocuments.documentId, row.id));
      return true;
    });
    if (archived) invalidate(context);
    return archived ? response(true, '문서를 삭제했습니다.', input.id) : response(false, '문서가 이미 변경되었습니다.');
  });

async function getVersion(context: Context, id: string) {
  const [version] = await context.db.select({ version: documentVersions }).from(documentVersions)
    .innerJoin(documents, eq(documents.id, documentVersions.documentId))
    .where(and(eq(documentVersions.id, id), active));
  return version?.version;
}

export const documentOriginal = procedure.mutation.name('documents.original')
  .input(v.object({ id: v.string() })).output(v.object({ url: v.optional(v.string()) }))
  .handler(async ({ context, input }) => {
    authorized(context);
    const version = await getVersion(context, input.id);
    if (!version?.storageId) return { url: undefined };
    const grant = await context.storage.createReadGrant(version.storageId, {
      ttlSeconds: 60, disposition: version.filename?.toLowerCase().endsWith('.pdf') ? 'inline' : 'attachment',
    });
    return { url: grant.url };
  });

export const documentRetry = procedure.mutation.name('documents.retry')
  .input(v.object({ id: v.string() })).output(resultSchema)
  .handler(async ({ context, input }) => {
    authorized(context);
    const version = await getVersion(context, input.id);
    if (!version?.storageId || !version.filename || version.parsingStatus !== 'failed') return response(false, '재처리할 원본이 없습니다.');
    const file = await context.storage.get(version.storageId);
    if (!file) return response(false, '보관된 원본을 찾지 못했습니다.');
    const parsed = await parseDocument(file.buffer, readDocumentFile(file.buffer, version.filename));
    const [row] = await context.db.update(documentVersions).set(parsed)
      .where(and(eq(documentVersions.id, input.id), eq(documentVersions.parsingStatus, 'failed'))).returning({ id: documentVersions.id });
    if (row) invalidate(context);
    return response(Boolean(row) && parsed.parsingStatus === 'ready', row
      ? parsed.parsingError || '텍스트를 추출했습니다.' : '이미 처리한 버전입니다.', version.documentId);
  });

export const documentActivate = procedure.mutation.name('documents.activate')
  .input(v.object({ id: v.string(), revision: v.number(), versionId: v.string() })).output(resultSchema)
  .handler(async ({ context, input }) => {
    const actor = authorized(context);
    try {
      await context.db.transaction(async tx => {
        const [doc] = await tx.update(documents).set({ revision: input.revision + 1 })
          .where(and(eq(documents.id, input.id), active, eq(documents.revision, input.revision))).returning({ id: documents.id });
        if (!doc) throw new DocumentInputError('문서가 이미 변경되었습니다. 다시 불러와 주세요.');
        const [version] = await tx.select().from(documentVersions)
          .where(and(eq(documentVersions.documentId, doc.id), eq(documentVersions.id, input.versionId)));
        if (!version || version.current || version.effectiveDate > today() || version.parsingStatus === 'failed') {
          throw new DocumentInputError('시행일이 도래하고 처리가 완료된 버전만 현행으로 지정할 수 있습니다.');
        }
        await tx.update(documentVersions).set({ current: false })
          .where(and(eq(documentVersions.documentId, doc.id), eq(documentVersions.current, true)));
        await tx.update(documentVersions).set({ current: true }).where(eq(documentVersions.id, version.id));
        await clearDocumentIndex(tx, doc.id);
        await requestFaqReview(tx, doc.id, actor);
      });
      invalidate(context);
      return response(true, '현행 버전을 변경했습니다.', input.id);
    } catch (error) {
      if (error instanceof DocumentInputError) return response(false, error.message);
      throw error;
    }
  });

export const documentFaqLinks = procedure.query.name('documents.faqLinks')
  .input(v.object({ id: v.string() }))
  .output(v.object({ items: v.array(v.object({
    documentId: v.string(), title: v.string(), section: v.string(), page: v.string(),
  })) }))
  .handler(async ({ context, input }) => {
    authorized(context);
    const items = await context.db.select({
      documentId: documents.id, title: documents.title, section: faqDocuments.section, page: faqDocuments.page,
    }).from(faqDocuments).innerJoin(documents, eq(documents.id, faqDocuments.documentId))
      .where(and(active, eq(faqDocuments.faqId, input.id))).orderBy(asc(documents.title));
    return { items };
  });
