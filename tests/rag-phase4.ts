import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, realpath, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { eq } from 'drizzle-orm';
import { documentActivate, documentArchive, documentDetail, documentEdit, documentSave } from '../gencow/documentsAdmin';
import { emptyContact } from '../gencow/contactFields';
import { contactArchive, contactSave } from '../gencow/contactsAdmin';
import { faqSave } from '../gencow/faqAdmin';
import { indexSource, ragSearch, ragStatus, retrieve } from '../gencow/ragAdmin';
import { chunkDocument, cosine } from '../gencow/ragRanking';
import { ragIndex } from '../gencow/schema';

const root = await realpath('.gencow');
const folder = await mkdtemp(join(root, 'rag-test-'));
let pg = new PGlite(folder);
const user = { id: 'rag-admin', email: 'rag-test@example.test' };
process.env.FAQ_ADMIN_EMAILS = user.email;
delete process.env.RAG_OLLAMA_MODEL;
function context(actor?: typeof user) {
  return { db: drizzle({ client: pg }), auth: { requireAuth() {
    if (!actor) throw new Error('TEST_UNAUTHENTICATED');
    return actor;
  } }, realtime: { invalidate() {} } } as unknown as Parameters<typeof ragSearch.handler>[0];
}
const fixture = { metadata: { title: '장치 이용 매뉴얼', type: '규정', documentNumber: '검수-001', category: '',
  department: '', source: '합성 매뉴얼', location: '', visibility: 'public', remarks: '관리자 비고' },
  effectiveDate: '2020-01-01', label: '1', method: 'manual', textKind: 'original',
  body: '# 초기 안내\n일반 정보\n제2조 복구 절차\n고장난 단말기를 재부팅하고 복구 모드를 실행합니다.' };
// Known vectors exercise persistence and ranking. They never configure the application adapter.
const vectors = { model: 'unit-test-only', async embed(input: readonly string[]) {
  return input.map(() => [1, 0.5, 0]);
} };

try {
  for (const name of (await readdir('gencow/migrations')).sort()) {
    await pg.exec(await readFile(join('gencow/migrations', name, 'migration.sql'), 'utf8'));
  }
  const admin = context(user);
  await assert.rejects(() => ragStatus.handler(context(), { page: 0 }), /TEST_UNAUTHENTICATED/);
  await assert.rejects(() => ragSearch.handler(context({ ...user, email: 'staff@example.test' }), {
    question: '복구', scope: 'admin',
  }), { code: 'APP_AUTHORIZATION_DENIED' });
  assert.equal(chunkDocument(fixture.body)[1].section, '제2조 복구 절차');
  assert.ok(chunkDocument('문'.repeat(2400)).every(l => l.text.length <= 1000));
  assert.equal(cosine([1, 0], [0, 1]), 0);
  assert.equal(cosine([0], [1]), null);

  const directory = { ...emptyContact, department: '합성 정보지원 부서', task: '가상장비 교체지원',
    assignee: '비공개 가상 담당자', phone: '000-000-0911' };
  const added = await contactSave.handler(admin, { changes: [{ values: directory }] });
  assert.equal(added.ok, true);
  const contactId = added.ids[0];
  const searchDirectory = (scope: string) => ragSearch.handler(admin, { question: directory.task, scope });
  const hit = (await searchDirectory('admin')).hits.find(item => item.id === contactId);
  assert.equal(hit?.kind, 'contact');
  assert.equal(hit.origin, directory.department);
  assert.ok(hit.chunk.includes(directory.phone));
  assert.ok(!hit.chunk.includes(directory.assignee));
  assert.equal(hit.vector, undefined);
  assert.ok(!(await searchDirectory('public')).hits.some(item => item.id === contactId));
  assert.ok(!(await ragStatus.handler(admin, { page: 0 })).items.some(item => item.id === contactId));
  assert.equal((await contactSave.handler(admin, { changes: [{ id: contactId, revision: 1,
    values: { ...directory, phone: '000-000-0912' },
  }] })).ok, true);
  assert.ok((await searchDirectory('admin')).hits.find(item => item.id === contactId)?.chunk.includes('000-000-0912'));
  assert.equal((await contactArchive.handler(admin, { id: contactId, revision: 2 })).ok, true);
  assert.ok(!(await searchDirectory('admin')).hits.some(item => item.id === contactId));

  const saved = await documentSave.handler(admin, fixture);
  const id = saved.id!;
  const [first] = (await documentDetail.handler(admin, { id })).versions;
  const internal = await documentSave.handler(admin, {
    ...fixture, metadata: { ...fixture.metadata, title: '내부 합성 매뉴얼', visibility: 'internal' },
  });
  const reference = await documentSave.handler(admin, { ...fixture,
    metadata: { ...fixture.metadata, title: '복구 참조 정보만' }, method: 'reference' });
  await documentSave.handler(admin, { ...fixture,
    metadata: { ...fixture.metadata, title: '미래 복구 문서' }, effectiveDate: '2099-01-01' });
  const faq = { category: '검수', question: '단말기 복구 절차', answer: '복구 메뉴를 열어 주세요.',
    department: '', phone: '', reference: '합성 안내', remarks: '노출금지 검수' };
  const published = await faqSave.handler(admin, { changes: [{ values: faq, status: 'published',
    links: [{ documentId: id, section: '제2조', page: '3' }] }] });
  await faqSave.handler(admin, { changes: [{ values: { ...faq, question: '복구 임시 문항' } }] });

  const search = await ragSearch.handler(admin, { question: '단말기 복구', scope: 'public' });
  assert.equal(search.mode, 'keyword');
  assert.equal(search.model, '');
  assert.equal(search.hits.find(hit => hit.kind === 'faq')?.references[0].page, '3');
  assert.ok(search.hits.some(hit => hit.id === first.id && hit.section === '제2조 복구 절차'));
  assert.ok(!JSON.stringify(search).includes(faq.remarks));
  assert.ok(!search.hits.some(hit => /내부 합성|참조 정보만|미래 복구|임시/.test(hit.title)));
  assert.ok(search.hits.every(hit => hit.vector === undefined));
  const protectedSearch = await ragSearch.handler(admin, { question: '복구', scope: 'admin' });
  assert.ok(protectedSearch.hits.some(hit => hit.title === '내부 합성 매뉴얼'));
  assert.ok((await ragSearch.handler(admin, { question: 'xyzzq', scope: 'public' })).reason);
  assert.ok(reference.ok && internal.ok);
  console.log('PASS 한국어 키워드·구조 청킹·FAQ/문서 통합·출처/조항/페이지·공개 및 시행일 필터');

  const key = `document:${first.id}`;
  assert.equal((await indexSource(admin, key)).ok, false);
  assert.equal((await indexSource(admin, key, { ...vectors, async embed() { throw new Error('test model unavailable'); } })).ok, false);
  assert.equal((await admin.db.select().from(ragIndex).where(eq(ragIndex.sourceKey, key)))[0].state, 'failed');
  assert.equal((await indexSource(admin, key, vectors)).ok, true);
  assert.equal((await indexSource(admin, `faq:${published.ids[0]}`, vectors)).ok, true);
  await pg.close();
  pg = new PGlite(folder);
  const live = context(user);
  const hybrid = await retrieve(live, '복구', 'public', vectors);
  assert.equal(hybrid.mode, 'hybrid');
  assert.ok(hybrid.hits.some(hit => (hit.vector ?? 0) > 0.99));
  assert.ok((await retrieve(live, '복구', 'public', { ...vectors, model: 'different-model' })).hits.every(hit => hit.vector === undefined));
  assert.equal((await documentEdit.handler(live, { id, revision: 1, metadata: { ...fixture.metadata, title: '개정할 장치 규정' } })).ok, true);
  assert.equal((await live.db.select().from(ragIndex).where(eq(ragIndex.sourceKey, key))).length, 0);
  assert.equal((await documentSave.handler(live, { ...fixture, documentId: id, revision: 2, label: '2', body: '제3조\n복구 최신 내용' })).ok, true);
  const pending = (await documentDetail.handler(live, { id })).versions.find(version => version.label === '2')!;
  assert.equal((await documentActivate.handler(live, { id, revision: 3, versionId: pending.id })).ok, true);
  assert.equal((await live.db.select().from(ragIndex)).length, 0);
  const current = await retrieve(live, '복구', 'public', vectors);
  assert.ok(current.hits.some(hit => hit.id === pending.id));
  assert.ok(current.hits.every(hit => hit.id !== first.id && hit.kind !== 'faq'));
  assert.equal((await indexSource(live, `document:${pending.id}`, vectors)).ok, true);
  assert.equal((await documentArchive.handler(live, { id, revision: 4 })).ok, true);
  assert.equal((await live.db.select().from(ragIndex)).length, 0);
  assert.ok((await retrieve(live, '복구', 'public')).hits.every(hit => hit.id !== pending.id));
  console.log('PASS 벡터 실패/재처리·영구 저장·코사인/재정렬·모델 분리·개정/삭제 인덱스 무효화');
} finally {
  await pg.close();
  const target = await realpath(folder);
  if (dirname(target) === root) await rm(target, { recursive: true });
}
