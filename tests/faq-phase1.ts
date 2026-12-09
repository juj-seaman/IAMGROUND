import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, realpath, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import type { FaqValues } from '../gencow/faqFields';
import { faqAccess, faqDelete, faqExport, faqList, faqPreview, faqSave } from '../gencow/faqAdmin';
import { answerInquiry, catalog } from '../gencow/inquiries';
import { encodeFaqWorkbook, readFaqWorkbook } from '../src/lib/faqWorkbook';

const directory = await mkdtemp('.gencow/faq-test-');
let database = new PGlite(directory);
const editor = { id: 'test-admin', email: 'admin@example.test' };
const ordinary = { id: 'test-staff', email: 'staff@example.test' };
process.env.FAQ_ADMIN_EMAILS = editor.email;
const invalidations = new Set<string>();

function context(user?: typeof editor) {
  return {
    db: drizzle({ client: database }),
    auth: { requireAuth: () => {
      if (!user) throw new Error('TEST_UNAUTHENTICATED');
      return user;
    } },
    realtime: { invalidate: (name: string) => invalidations.add(name) },
  } as unknown as Parameters<typeof faqSave.handler>[0];
}

const inquiry: FaqValues = {
  category: '통합 검수', question: '검수용 가상 시스템에 어떻게 접속하나요?',
  answer: '가상 테스트 안내입니다.', department: '테스트 부서', reference: '테스트 가이드 1쪽',
  phone: '000-000-0000', remarks: '관리자 전용 검수 문구',
};

try {
  for (const folder of (await readdir('gencow/migrations')).sort()) {
    const sql = await readFile(join('gencow/migrations', folder, 'migration.sql'), 'utf8');
    await database.exec(sql);
  }
  const admin = context(editor);
  const staff = context(ordinary);
  const anonymous = context();
  assert.equal((await faqAccess.handler(admin, undefined)).allowed, true);
  assert.equal((await faqAccess.handler(staff, undefined)).allowed, false);
  await assert.rejects(() => faqList.handler(anonymous, { search: '', page: 0 }), /TEST_UNAUTHENTICATED/);
  await assert.rejects(() => faqList.handler(staff, { search: '', page: 0 }), { code: 'APP_AUTHORIZATION_DENIED' });
  await assert.rejects(() => faqSave.handler(staff, { changes: [{ values: inquiry }] }), { code: 'APP_AUTHORIZATION_DENIED' });
  await assert.rejects(() => faqExport.handler(staff, undefined), { code: 'APP_AUTHORIZATION_DENIED' });
  await assert.rejects(() => faqPreview.handler(staff, { questions: [inquiry.question] }), { code: 'APP_AUTHORIZATION_DENIED' });
  await assert.rejects(() => faqDelete.handler(staff, { id: 'FAQ-01', revision: 1 }), { code: 'APP_AUTHORIZATION_DENIED' });
  console.log('PASS 관리자 읽기·쓰기·내보내기·삭제 권한');

  assert.equal((await answerInquiry.handler(anonymous, { question: 'VDI 접속 방법' })).id, 'FAQ-01');
  assert.equal((await answerInquiry.handler(anonymous, { question: '부산본원 주소가 어디인가요?' })).id, 'WEB-02');
  assert.equal((await answerInquiry.handler(anonymous, { question: '외부망 VDI 비밀번호 초기화' })).kind, 'route');
  const bytes = await encodeFaqWorkbook([inquiry]);
  const workbook = await readFaqWorkbook(new File([new Uint8Array(bytes)], 'faq.xlsx'));
  assert.deepEqual(workbook.columns, [0, 1, 2, 3, 4, 5, 6]);
  assert.deepEqual(workbook.rows[1].map(cell => cell.text), Object.values(inquiry));
  await assert.rejects(() => readFaqWorkbook(new File(['not xlsx'], 'broken.xlsx')), /유효한 XLSX/);
  console.log('PASS 7개 표준 열과 데이터의 실제 XLSX 왕복');

  const empty = await faqSave.handler(admin, { changes: [{ values: { ...inquiry, question: '!!!' } }] });
  assert.equal(empty.ok, false);
  const created = await faqSave.handler(admin, { changes: [{ values: inquiry }] });
  assert.equal(created.ok, true);
  const [id] = created.ids;
  assert.match(id, /^[0-9a-f-]{36}$/);
  assert.equal((await answerInquiry.handler(anonymous, { question: inquiry.question })).kind, 'hold');
  const existing = await faqPreview.handler(admin, { questions: [inquiry.question] });
  assert.equal(existing.matches[0].id, id);
  const duplicate = await faqSave.handler(admin, { changes: [
    { values: { ...inquiry, question: '롤백되어야 하는 FAQ' } }, { values: inquiry },
  ] });
  assert.equal(duplicate.ok, false);
  assert.equal((await faqList.handler(admin, { search: '롤백되어야', page: 0 })).items.length, 0);
  assert.equal((await faqSave.handler(admin, { changes: [{ id, revision: 1, values: inquiry, status: 'published' }] })).ok, true);
  const stale = await faqSave.handler(admin, { changes: [{ id, revision: 1, values: { ...inquiry, answer: '오래된 편집' } }] });
  assert.equal(stale.ok, false);
  const published = await answerInquiry.handler(anonymous, { question: inquiry.question });
  assert.equal(published.answer, inquiry.answer);
  assert.equal(published.route, inquiry.phone);
  assert.ok(!JSON.stringify(published).includes(inquiry.remarks));
  assert.ok((await catalog.handler(anonymous, undefined)).items.some(item => item.id === id && item.tagLabel === inquiry.category));
  assert.ok(invalidations.has('inquiries.catalog'));
  console.log('PASS 자동 ID·중복 시 전체 롤백·개정 충돌·공개 승인과 채팅 반영');

  await database.close();
  database = new PGlite(directory);
  const restored = await faqList.handler(context(editor), { search: '가상 시스템', page: 0 });
  assert.equal(restored.items[0].id, id);
  assert.equal(restored.items[0].remarks, inquiry.remarks);
  assert.ok((await faqExport.handler(context(editor), undefined)).items.some(item => item.id === id));
  assert.equal((await faqDelete.handler(context(editor), { id, revision: 1 })).ok, false);
  assert.equal((await faqSave.handler(context(editor), { changes: [{
    id, revision: 2, values: { ...inquiry, answer: '수정한 안내' }, status: 'published',
  }] })).ok, true);
  assert.equal((await answerInquiry.handler(context(), { question: inquiry.question })).answer, '수정한 안내');
  assert.equal((await faqSave.handler(context(editor), { changes: [{
    id, revision: 3, values: inquiry, status: 'inactive',
  }] })).ok, true);
  assert.equal((await answerInquiry.handler(context(), { question: inquiry.question })).kind, 'hold');
  assert.equal((await faqDelete.handler(context(editor), { id, revision: 4 })).ok, true);
  assert.equal((await answerInquiry.handler(context(), { question: inquiry.question })).kind, 'hold');
  console.log('PASS 디스크 DB 재연결 후 검색·내보내기·삭제 및 공개 응답 제거');
} finally {
  await database.close();
  const testDirectory = await realpath(directory);
  if (dirname(testDirectory) === await realpath('.gencow')) {
    await rm(testDirectory, { recursive: true });
  }
}
