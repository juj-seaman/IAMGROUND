import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, realpath, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { contactFields, emptyContact } from '../gencow/contactFields';
import { contactArchive, contactList, contactSave } from '../gencow/contactsAdmin';
import { faqSave } from '../gencow/faqAdmin';
import { answerInquiry } from '../gencow/inquiries';
import { encodeWorkbook, readWorkbook } from '../src/lib/faqWorkbook';

const root = await realpath('.gencow');
const folder = await mkdtemp(join(root, 'contact-test-'));
let db = new PGlite(folder);
const admin = { id: 'test-admin', email: 'contact-admin@example.test' };
process.env.FAQ_ADMIN_EMAILS = admin.email;
function context(actor?: typeof admin) {
  return { db: drizzle({ client: db }), auth: { requireAuth() {
    if (!actor) throw new Error('TEST_UNAUTHENTICATED');
    return actor;
  } }, realtime: { invalidate() {} } } as unknown as Parameters<typeof contactSave.handler>[0];
}
const values = { ...emptyContact, department: '가상 업무팀', task: '합성 장비 지원', phone: '000-000-0100',
  assignee: '가상담당자', visibility: '공개', remarks: '비공개 검수 메모' };
const faq = { category: '검수', question: '가상 지원은 어디인가요?', answer: '등록된 합성 안내입니다.',
  department: '공개 FAQ 부서', phone: '000-000-0999', reference: '', remarks: '' };

try {
  for (const name of (await readdir('gencow/migrations')).sort()) {
    await db.exec(await readFile(join('gencow/migrations', name, 'migration.sql'), 'utf8'));
  }
  const user = context(admin), anon = context();
  await assert.rejects(() => contactList.handler(anon, { search: '', page: 0 }), /TEST_UNAUTHENTICATED/);
  await assert.rejects(() => contactSave.handler(context({ ...admin, email: 'staff@example.test' }), { changes: [{ values }] }),
    { code: 'APP_AUTHORIZATION_DENIED' });
  const sheet = new File([new Uint8Array(await encodeWorkbook([values], contactFields, '담당업무'))], 'contacts.xlsx');
  const parsed = await readWorkbook(sheet, contactFields);
  assert.deepEqual(parsed.columns, contactFields.map((_, index) => index));
  assert.deepEqual(parsed.rows[1].map(cell => cell.text), contactFields.map(field => values[field.key]));
  const bad = await contactSave.handler(user, { changes: [{ values: { ...values, phone: '임의 번호' } }] });
  assert.equal(bad.ok, false);
  const saved = await contactSave.handler(user, { changes: [{ values }] });
  const id = saved.ids[0];
  assert.match(id, /^[0-9a-f-]{36}$/);
  assert.equal((await contactSave.handler(user, { changes: [
    { values: { ...values, task: '롤백 대상' } }, { values },
  ] })).ok, false);
  assert.equal((await contactList.handler(user, { search: '롤백', page: 0 })).items.length, 0);
  assert.equal((await faqSave.handler(user, { changes: [{ values: faq, status: 'published', contactId: 'missing' }] })).ok, false);
  assert.equal((await faqSave.handler(user, { changes: [{ values: faq, status: 'published', contactId: id }] })).ok, true);
  const answer = () => answerInquiry.handler(context(), { question: faq.question });
  assert.equal((await answer()).route, values.phone);
  assert.equal((await answer()).assignee, undefined);
  assert.ok(!JSON.stringify(await answer()).includes(values.remarks));
  assert.equal((await contactSave.handler(user, { changes: [{
    id, revision: 1, values: { ...values, phone: '000-000-0200', showAssignee: '예' },
  }] })).ok, true);
  assert.equal((await answer()).route, '000-000-0200');
  assert.equal((await answer()).assignee, values.assignee);
  assert.equal((await contactSave.handler(user, { changes: [{ id, revision: 1, values }] })).ok, false);
  assert.equal((await contactSave.handler(user, { changes: [{ id, revision: 2, values: { ...values, visibility: '내부' } }] })).ok, true);
  assert.equal((await answer()).route, undefined);
  assert.equal((await answer()).department, faq.department);
  await db.close();
  db = new PGlite(folder);
  const restarted = context(admin);
  assert.equal((await contactList.handler(restarted, { search: values.task, page: 0 })).items[0].id, id);
  assert.equal((await contactArchive.handler(restarted, { id, revision: 3 })).ok, true);
  assert.equal((await answer()).route, undefined);
  assert.equal((await contactList.handler(restarted, { search: values.task, page: 0 })).items.length, 0);
  console.log('PASS 담당업무 관리자 접근·엑셀 왕복·중복 롤백·영구 저장·FAQ 실시간 조회·공개 범위 및 삭제');
} finally {
  await db.close();
  const target = await realpath(folder);
  if (dirname(target) === root) await rm(target, { recursive: true });
}
