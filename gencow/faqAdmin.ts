import { v } from '@gencow/core';
import { and, asc, desc, eq, ilike, inArray, isNull, or } from 'drizzle-orm';
import { assertAdmin, isAdmin } from './storageAdmin';
import { faqFields, normalizeQuestion, validateFaq, type FaqValues } from './faqFields';
import { procedure } from './runtime';
import { contacts, documents, faqDocuments, faqs, ragIndex } from './schema';

const fields = {
  category: v.string(), question: v.string(), answer: v.string(), department: v.string(),
  reference: v.string(), phone: v.string(), remarks: v.string(),
};
const valuesSchema = v.object(fields);
const rowSchema = v.object({
  ...fields, id: v.string(), revision: v.number(), status: v.string(), updatedAt: v.string(),
  contactId: v.optional(v.string()),
});
const writeSchema = v.object({
  values: valuesSchema, id: v.optional(v.string()), revision: v.optional(v.number()),
  status: v.optional(v.string()),
  contactId: v.optional(v.string()),
  links: v.optional(v.array(v.object({ documentId: v.string(), section: v.string(), page: v.string() }))),
});
type Write = {
  values: FaqValues;
  id?: string;
  revision?: number;
  status?: string;
  contactId?: string;
  links?: { documentId: string; section: string; page: string }[];
};

class FaqWriteError extends Error {}

function cleanValues(raw: FaqValues): FaqValues {
  const values = { ...raw };
  for (const { key } of faqFields) values[key] = values[key].trim();
  const errors = validateFaq(values);
  if (errors.length) throw new FaqWriteError(errors.join(' '));
  return values;
}

function serialize(row: typeof faqs.$inferSelect) {
  return {
    id: row.id, revision: row.revision, status: row.status, updatedAt: row.updatedAt.toISOString(),
    category: row.category, question: row.question, answer: row.answer, department: row.department,
    reference: row.reference, phone: row.phone, remarks: row.remarks,
    contactId: row.contactId ?? undefined,
  };
}

export const faqAccess = procedure.query
  .name('adminFaq.access')
  .output(v.object({ allowed: v.boolean() }))
  .handler(({ context }) => ({ allowed: isAdmin(context.auth.requireAuth().email) }));

export const faqList = procedure.query
  .name('adminFaq.list')
  .input(v.object({ search: v.string(), page: v.number() }))
  .output(v.object({ items: v.array(rowSchema), hasMore: v.boolean() }))
  .handler(async ({ context, input }) => {
    assertAdmin(context.auth.requireAuth().email);
    const page = Math.max(0, Math.min(10_000, Math.trunc(input.page)));
    const pattern = `%${input.search.trim().slice(0, 300).replace(/[\\%_]/g, '\\$&')}%`;
    const rows = await context.db.select().from(faqs)
      .where(or(ilike(faqs.question, pattern), ilike(faqs.answer, pattern),
        ilike(faqs.category, pattern), ilike(faqs.department, pattern)))
      .orderBy(desc(faqs.updatedAt), asc(faqs.id)).limit(26).offset(page * 25);
    return { items: rows.slice(0, 25).map(serialize), hasMore: rows.length > 25 };
  });

export const faqExport = procedure.query
  .name('adminFaq.export')
  .output(v.object({ items: v.array(rowSchema) }))
  .handler(async ({ context }) => {
    assertAdmin(context.auth.requireAuth().email);
    const rows = await context.db.select().from(faqs).orderBy(asc(faqs.id)).limit(10_001);
    if (rows.length > 10_000) throw new Error('FAQ_EXPORT_LIMIT');
    return { items: rows.map(serialize) };
  });

export const faqPreview = procedure.mutation
  .name('adminFaq.preview')
  .input(v.object({ questions: v.array(v.string()) }))
  .output(v.object({ matches: v.array(v.object({
    key: v.string(), id: v.string(), revision: v.number(), question: v.string(),
  })) }))
  .handler(async ({ context, input }) => {
    assertAdmin(context.auth.requireAuth().email);
    if (input.questions.length > 200 || input.questions.some(value => value.length > 300)) throw new Error('FAQ_IMPORT_LIMIT');
    const keys = [...new Set(input.questions.map(normalizeQuestion).filter(Boolean))];
    if (!keys.length) return { matches: [] };
    const matches = await context.db.select({
      key: faqs.questionKey, id: faqs.id, revision: faqs.revision, question: faqs.question,
    }).from(faqs).where(inArray(faqs.questionKey, keys));
    return { matches };
  });

export const faqSave = procedure.mutation
  .name('adminFaq.save')
  .input(v.object({ changes: v.array(writeSchema) }))
  .output(v.object({ ok: v.boolean(), message: v.string(), ids: v.array(v.string()) }))
  .handler(async ({ context, input }) => {
    const admin = context.auth.requireAuth();
    assertAdmin(admin.email);
    if (!input.changes.length || input.changes.length > 200) {
      return { ok: false, message: '한 번에 FAQ를 1~200건 저장할 수 있습니다.', ids: [] };
    }
    try {
      const changes = input.changes.map((change: Write): Omit<Write, 'status'> & {
        status: typeof faqs.$inferInsert.status; questionKey: string;
      } => {
        const status = change.status;
        if (status !== undefined && status !== 'draft' && status !== 'published' && status !== 'inactive' && status !== 'review') {
          throw new FaqWriteError('올바른 FAQ 상태를 선택해 주세요.');
        }
        const values = cleanValues(change.values);
        if (change.links) {
          const ids = change.links.map(link => link.documentId);
          if (ids.length > 50 || new Set(ids).size !== ids.length ||
              change.links.some(link => link.documentId.length > 100 || link.section.length > 300 ||
                link.page.length > 80 || /\0/.test(link.section + link.page))) {
            throw new FaqWriteError('참고문서 연결 항목 또는 조항·페이지를 확인해 주세요.');
          }
        }
        return { ...change, status, values, questionKey: normalizeQuestion(values.question) };
      });
      const ids = await context.db.transaction(async (tx) => {
        const documentIds = [...new Set(changes.flatMap(change => change.links?.map(link => link.documentId) ?? []))].sort();
        if (documentIds.length) {
          const available = await tx.select({ id: documents.id }).from(documents)
            .where(and(isNull(documents.archivedAt), inArray(documents.id, documentIds))).orderBy(asc(documents.id)).for('update');
          if (available.length !== documentIds.length) throw new FaqWriteError('삭제된 참고문서가 있습니다. 연결 목록을 확인해 주세요.');
        }
        const saved: string[] = [];
        for (const change of changes) {
          const { id, revision, status, values, questionKey, links, contactId } = change;
          if (contactId) {
            const [contact] = await tx.select({ id: contacts.id }).from(contacts)
              .where(and(eq(contacts.id, contactId), isNull(contacts.archivedAt)));
            if (!contact) throw new FaqWriteError('유효한 담당업무를 선택해 주세요.');
          }
          const fields = { ...values, questionKey, updatedBy: admin.id, updatedAt: new Date(),
            ...(contactId === undefined ? {} : { contactId: contactId || null }) };
          let savedId: string;
          if (id === undefined) {
            const [created] = await tx.insert(faqs).values({
              ...fields, id: crypto.randomUUID(), status: status ?? 'draft', createdBy: admin.id,
            }).onConflictDoNothing({ target: faqs.questionKey }).returning({ id: faqs.id });
            if (!created) throw new FaqWriteError(`이미 등록된 질문입니다. ${values.question}`);
            savedId = created.id;
          } else {
            if (!Number.isSafeInteger(revision) || !revision || revision < 1) {
              throw new FaqWriteError('수정할 FAQ의 개정 번호를 확인해 주세요.');
            }
            const [updated] = await tx.update(faqs).set({
              ...fields, ...(status === undefined ? {} : { status }), revision: revision + 1,
            }).where(and(eq(faqs.id, id), eq(faqs.revision, revision))).returning({ id: faqs.id });
            if (!updated) throw new FaqWriteError('FAQ가 이미 변경되거나 삭제되었습니다. 목록을 새로고침해 주세요.');
            savedId = updated.id;
            await tx.delete(ragIndex).where(eq(ragIndex.faqId, savedId));
          }
          if (links !== undefined) {
            await tx.delete(faqDocuments).where(eq(faqDocuments.faqId, savedId));
            if (links.length) await tx.insert(faqDocuments).values(links.map(link => ({
              ...link, faqId: savedId, section: link.section.trim(), page: link.page.trim(),
            })));
          }
          saved.push(savedId);
        }
        return saved;
      });
      context.realtime.invalidate('adminFaq.list');
      context.realtime.invalidate('inquiries.catalog');
      context.realtime.invalidate('inquiries.answer');
      context.realtime.invalidate('documents.faqLinks');
      context.realtime.invalidate('rag.status');
      return { ok: true, message: `${ids.length}건을 저장했습니다.`, ids };
    } catch (error) {
      if (error instanceof FaqWriteError) return { ok: false, message: error.message, ids: [] };
      const cause = error instanceof Error ? error.cause : error;
      if ([error, cause].some(value => typeof value === 'object' && value !== null && 'code' in value && value.code === '23505')) {
        return { ok: false, message: '이미 등록된 질문입니다. 다른 질문을 입력해 주세요.', ids: [] };
      }
      throw error;
    }
  });

export const faqDelete = procedure.mutation
  .name('adminFaq.delete')
  .input(v.object({ id: v.string(), revision: v.number() }))
  .output(v.object({ ok: v.boolean() }))
  .handler(async ({ context, input }) => {
    assertAdmin(context.auth.requireAuth().email);
    const [deleted] = await context.db.delete(faqs)
      .where(and(eq(faqs.id, input.id), eq(faqs.revision, input.revision))).returning({ id: faqs.id });
    if (deleted) {
      context.realtime.invalidate('rag.status');
      context.realtime.invalidate('adminFaq.list');
      context.realtime.invalidate('inquiries.catalog');
      context.realtime.invalidate('inquiries.answer');
    }
    return { ok: Boolean(deleted) };
  });
