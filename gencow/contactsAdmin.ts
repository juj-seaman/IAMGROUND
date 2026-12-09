import { v } from '@gencow/core';
import { and, asc, eq, ilike, isNull, or } from 'drizzle-orm';
import { contactFields, contactKey, validateContact, type ContactValues } from './contactFields';
import { procedure } from './runtime';
import { contacts } from './schema';
import { assertAdmin } from './storageAdmin';

const fields = {
  department: v.string(), task: v.string(), category: v.string(), assignee: v.string(), phone: v.string(),
  system: v.string(), visibility: v.string(), showAssignee: v.string(), state: v.string(), remarks: v.string(),
};
const row = v.object({ ...fields, id: v.string(), revision: v.number() });
class ContactError extends Error {}

export const contactList = procedure.query.name('contacts.list')
  .input(v.object({ search: v.string(), page: v.number() }))
  .output(v.object({ items: v.array(row), hasMore: v.boolean() }))
  .handler(async ({ context, input }) => {
    assertAdmin(context.auth.requireAuth().email);
    const pattern = `%${input.search.trim().slice(0, 300).replace(/[\\%_]/g, '\\$&')}%`;
    const rows = await context.db.select().from(contacts).where(and(isNull(contacts.archivedAt),
      or(ilike(contacts.department, pattern), ilike(contacts.task, pattern), ilike(contacts.category, pattern),
        ilike(contacts.assignee, pattern), ilike(contacts.phone, pattern), ilike(contacts.system, pattern))))
      .orderBy(asc(contacts.department), asc(contacts.task), asc(contacts.id))
      .limit(26).offset(Math.max(0, Math.min(10_000, Math.trunc(input.page))) * 25);
    return { items: rows.slice(0, 25), hasMore: rows.length > 25 };
  });

export const contactSave = procedure.mutation.name('contacts.save')
  .input(v.object({ changes: v.array(v.object({ values: v.object(fields), id: v.optional(v.string()), revision: v.optional(v.number()) })) }))
  .output(v.object({ ok: v.boolean(), message: v.string(), ids: v.array(v.string()) }))
  .handler(async ({ context, input }) => {
    const actor = context.auth.requireAuth();
    assertAdmin(actor.email);
    if (!input.changes.length || input.changes.length > 200) return { ok: false, message: '1~200건을 선택해 주세요.', ids: [] };
    try {
      const prepared = input.changes.map(change => {
        const values: ContactValues = { ...change.values };
        for (const { key } of contactFields) values[key] = values[key].trim();
        const errors = validateContact(values);
        if (errors.length) throw new ContactError(errors.join(' '));
        return { ...change, values };
      });
      const ids = await context.db.transaction(async tx => {
        const keys: string[] = [];
        for (const { values, id, revision } of prepared) {
          const data = { ...values, taskKey: contactKey(values), updatedAt: new Date(), updatedBy: actor.id };
          if (id !== undefined) {
            if (!Number.isSafeInteger(revision) || !revision || revision < 1) throw new ContactError('수정할 개정 번호를 확인해 주세요.');
            const [updated] = await tx.update(contacts).set({ ...data, revision: revision + 1 })
              .where(and(eq(contacts.id, id), eq(contacts.revision, revision), isNull(contacts.archivedAt))).returning({ id: contacts.id });
            if (!updated) throw new ContactError('이미 수정되거나 삭제되었습니다. 목록을 다시 확인해 주세요.');
            keys.push(updated.id);
          } else {
            const [created] = await tx.insert(contacts).values({ ...data, id: crypto.randomUUID() })
              .onConflictDoNothing().returning({ id: contacts.id });
            if (!created) throw new ContactError(`이미 등록된 부서·업무입니다. ${values.department} / ${values.task}`);
            keys.push(created.id);
          }
        }
        return keys;
      });
      context.realtime.invalidate('contacts.list');
      context.realtime.invalidate('adminFaq.list');
      context.realtime.invalidate('inquiries.answer');
      return { ok: true, message: `${ids.length}건을 저장했습니다.`, ids };
    } catch (error) {
      if (error instanceof ContactError) return { ok: false, message: error.message, ids: [] };
      const cause = error instanceof Error ? error.cause : undefined;
      if ([error, cause].some(value => typeof value === 'object' && value !== null && 'code' in value && value.code === '23505')) {
        return { ok: false, message: '이미 등록된 부서·업무입니다.', ids: [] };
      }
      throw error;
    }
  });

export const contactArchive = procedure.mutation.name('contacts.archive')
  .input(v.object({ id: v.string(), revision: v.number() })).output(v.object({ ok: v.boolean() }))
  .handler(async ({ context, input }) => {
    const actor = context.auth.requireAuth();
    assertAdmin(actor.email);
    const [row] = await context.db.update(contacts).set({
      archivedAt: new Date(), revision: input.revision + 1, updatedBy: actor.id, updatedAt: new Date(),
    }).where(and(eq(contacts.id, input.id), isNull(contacts.archivedAt), eq(contacts.revision, input.revision))).returning({ id: contacts.id });
    if (row) {
      context.realtime.invalidate('contacts.list');
      context.realtime.invalidate('adminFaq.list');
      context.realtime.invalidate('inquiries.answer');
    }
    return { ok: !!row };
  });
