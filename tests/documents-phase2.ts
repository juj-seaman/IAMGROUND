import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, readdir, realpath, rm, unlink, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { zipSync, strToU8 } from 'fflate';
import { documentActivate, documentArchive, documentDetail, documentEdit, documentEvidenceEligibility, documentFaqLinks, documentList,
  documentOriginal, documentRetry, documentSave, documentUpload } from '../gencow/documentsAdmin';
import { faqList, faqSave } from '../gencow/faqAdmin';
import { answerInquiry } from '../gencow/inquiries';
import { eq } from 'drizzle-orm';
import { documents, documentVersions } from '../gencow/schema';

const root = await realpath('.gencow');
const folder = await mkdtemp(join(root, 'doc-test-'));
const fileDirectory = join(folder, 'private-files');
const dbDirectory = join(folder, 'db');
await mkdir(fileDirectory);
let db = new PGlite(dbDirectory);
const allowed = { id: 'document-test-admin', email: 'document-test@example.test' };
process.env.FAQ_ADMIN_EMAILS = allowed.email;

function context(actor?: typeof allowed) {
  return {
    db: drizzle({ client: db }),
    auth: { requireAuth: () => {
      if (!actor) throw new Error('TEST_UNAUTHENTICATED');
      return actor;
    } },
    storage: {
      async storeBuffer(bytes: Buffer) {
        const id = crypto.randomUUID();
        await writeFile(join(fileDirectory, id), bytes);
        return id;
      },
      async get(id: string) { return { buffer: await readFile(join(fileDirectory, id)) }; },
      async createReadGrant(id: string) {
        await readFile(join(fileDirectory, id));
        return { url: `/test-read-grant/${id}` };
      },
      async delete(id: string) { await unlink(join(fileDirectory, id)); },
    },
    realtime: { invalidate() {} },
  } as unknown as Parameters<typeof documentSave.handler>[0];
}

function pdfFixture() {
  const stream = 'BT /F1 16 Tf 30 100 Td (Phase 2 PDF) Tj ET';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
  ];
  let content = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((object, i) => {
    offsets.push(content.length);
    content += `${i + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xref = content.length;
  return content + 'xref\n0 6\n0000000000 65535 f \n' + offsets.map(value =>
    `${String(value).padStart(10, '0')} 00000 n \n`).join('') + `trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
}

function officeFile() {
  return zipSync({
    '[Content_Types].xml': strToU8('<Types><Override ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'),
    'word/document.xml': strToU8('<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:p><w:r><w:t>DOCX 검수</w:t></w:r></w:p></w:document>'),
  });
}

const metadata = {
  title: '합성 참고문서', type: '규정', documentNumber: '검수-1', category: '통합 검수',
  department: '가상 부서', source: '합성 테스트', location: '', visibility: 'internal', remarks: '',
};
const initial = { metadata, label: '1', effectiveDate: '2020-01-01', method: 'manual', textKind: 'summary', body: '검수 본문' };
const user = context(allowed);
const anon = context();
const values = { category: '문서검수', question: '연결 문서가 있나요?', answer: '승인된 합성 답변',
  department: '', reference: '', phone: '', remarks: '' };

async function upload(name: string, contents: BlobPart) {
  return documentUpload.handler(user, {
    payload: JSON.stringify({ ...initial, metadata: { ...metadata, title: name } }),
    file: new File([contents], name),
  });
}

try {
  for (const name of (await readdir('gencow/migrations')).sort()) {
    await db.exec(await readFile(join('gencow/migrations', name, 'migration.sql'), 'utf8'));
  }
  await assert.rejects(() => documentList.handler(anon, { search: '', type: '', page: 0 }), /TEST_UNAUTHENTICATED/);
  await assert.rejects(() => documentOriginal.handler(context({ id: 'staff', email: 'staff@example.test' }), { id: 'fake' }),
    { code: 'APP_AUTHORIZATION_DENIED' });

  for (const [name, content, expected] of [
    ['fixture.txt', 'TXT 검수', 'TXT 검수'],
    ['fixture.pdf', pdfFixture(), 'Phase 2 PDF'],
    ['fixture.docx', new Uint8Array(officeFile()), 'DOCX 검수'],
    ['fixture.hwpx', new Uint8Array(zipSync({
      mimetype: strToU8('application/hwp+zip'),
      'Contents/section0.xml': strToU8('<hp:p xmlns:hp="http://www.hancom.co.kr/hwpml/2011/paragraph"><hp:run><hp:t>HWPX 검수</hp:t></hp:run></hp:p>'),
    })), 'HWPX 검수'],
  ] as const) {
    const saved = await upload(name, content);
    assert.equal(saved.ok, true);
    const detail = await documentDetail.handler(user, { id: saved.id! });
    const version = detail.versions[0];
    assert.equal(version.parsingStatus, 'ready', name);
    assert.ok(version.body.includes(expected), name);
    assert.ok((await documentOriginal.handler(user, { id: version.id })).url);
  }
  assert.equal((await upload('legacy.hwp', 'unsupported')).ok, false);
  assert.equal((await upload('bogus.pdf', '<html>bad</html>')).ok, false);
  const blank = await upload('blank.txt', '  ');
  const blankVersion = (await documentDetail.handler(user, { id: blank.id! })).versions[0];
  assert.equal(blankVersion.parsingStatus, 'failed');
  assert.equal((await documentRetry.handler(user, { id: blankVersion.id })).ok, false);
  assert.equal((await documentDetail.handler(user, { id: blank.id! })).versions[0].parsingStatus, 'failed');
  const interrupted = await upload('retry.txt', '재처리할 텍스트');
  const retryVersion = (await documentDetail.handler(user, { id: interrupted.id! })).versions[0];
  await user.db.update(documentVersions).set({ parsingStatus: 'failed', parsingError: '합성 이전 처리 오류', body: '', current: false })
    .where(eq(documentVersions.id, retryVersion.id));
  assert.equal((await documentRetry.handler(user, { id: retryVersion.id })).ok, true);
  assert.equal((await documentDetail.handler(user, { id: interrupted.id! })).versions[0].body, '재처리할 텍스트');
  console.log('PASS PDF·DOCX·HWPX·TXT 추출, 원본 저장, 파일 검증, 파싱 실패와 재처리');

  const document = await documentSave.handler(user, initial);
  const id = document.id!;
  assert.match(id, /^[0-9a-f-]{36}$/);
  const ref = await documentSave.handler(user, { ...initial, method: 'reference' });
  assert.equal((await documentDetail.handler(user, { id: ref.id! })).versions[0].body, '');
  assert.equal((await documentList.handler(user, { search: '검수-1', type: '없는 유형', page: 0 })).items.length, 0);
  assert.equal((await documentEdit.handler(user, { id, revision: 1, metadata: { ...metadata, title: '수정한 규정' } })).ok, true);
  const [faqA, faqB] = (await faqSave.handler(user, { changes: [
    { values, status: 'published', links: [
      { documentId: id, section: '제2조', page: '3' }, { documentId: ref.id!, section: '', page: '' },
    ] },
    { values: { ...values, question: '같은 문서 연결 질문' }, status: 'published', links: [{ documentId: id, section: '', page: '' }] },
  ] })).ids;
  assert.equal((await documentFaqLinks.handler(user, { id: faqA })).items.length, 2);
  assert.equal((await documentFaqLinks.handler(user, { id: faqB })).items[0].documentId, id);
  assert.equal((await documentDetail.handler(user, { id })).linkedFaqs.length, 2);
  assert.equal((await answerInquiry.handler(anon, { question: values.question })).kind, 'answer');

  const revision = await documentSave.handler(user, { ...initial, documentId: id, revision: 2, label: '2', body: '개정 본문' });
  assert.equal(revision.ok, true);
  const listing = await faqList.handler(user, { search: '문서검수', page: 0 });
  assert.equal(listing.items.length, 2);
  assert.ok(listing.items.every(item => item.status === 'review'));
  assert.equal((await answerInquiry.handler(anon, { question: values.question })).kind, 'hold');
  const versions = (await documentDetail.handler(user, { id })).versions;
  assert.equal(versions.find(item => item.current)?.label, '1');
  const next = versions.find(item => item.label === '2')!;
  assert.equal((await documentActivate.handler(user, { id, revision: 3, versionId: next.id })).ok, true);
  assert.equal((await documentSave.handler(user, { ...initial, documentId: id, revision: 4, label: '3', effectiveDate: '2099-01-01' })).ok, true);
  const future = (await documentDetail.handler(user, { id })).versions.find(item => item.label === '3')!;
  assert.equal((await documentActivate.handler(user, { id, revision: 5, versionId: future.id })).ok, false);
  const faq = (await faqList.handler(user, { search: values.question, page: 0 })).items[0];
  assert.equal((await faqSave.handler(user, { changes: [{ values, id: faqA, revision: faq.revision, links: [] }] })).ok, true);
  assert.equal((await documentFaqLinks.handler(user, { id: faqA })).items.length, 0);
  console.log('PASS 문서 CRUD·다대다 링크와 해제·개정 시 검토 전환·시행일 가드·버전 보존');

  await db.close();
  db = new PGlite(dbDirectory);
  const reopened = context(allowed);
  assert.equal((await documentDetail.handler(reopened, { id })).versions.find(item => item.current)?.label, '2');
  const candidates = await reopened.db.select({ id: documentVersions.documentId }).from(documentVersions)
    .innerJoin(documents, eq(documents.id, documentVersions.documentId))
    .where(documentEvidenceEligibility());
  assert.ok(candidates.some(item => item.id === id));
  assert.ok(!candidates.some(item => item.id === ref.id));
  assert.equal((await documentArchive.handler(reopened, { id, revision: 5 })).ok, true);
  assert.equal((await documentDetail.handler(reopened, { id })).document, undefined);
  assert.equal((await documentFaqLinks.handler(reopened, { id: faqB })).items.length, 0);
  console.log('PASS DB 재연결·독립 검색 후보와 참조 제외·문서 삭제 및 FAQ 연결 정리');
} finally {
  await db.close();
  const directory = await realpath(folder);
  if (dirname(directory) === root) await rm(directory, { recursive: true });
}
