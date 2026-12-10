import { v, type GencowCtx } from '@gencow/core';
import { and, asc, eq, inArray, isNull } from 'drizzle-orm';
import { createHash } from 'node:crypto';
import type { GencowSchema } from './generated/db-schema.gen';
import { documentEvidenceEligibility } from './documentsAdmin';
import { configuredEmbedding, type EmbeddingProvider } from './ragEmbedding';
import { chunkDocument, cosine, lexicalMatch, type Chunk } from './ragRanking';
import { contacts, documentVersions, documents, faqDocuments, faqs, ragIndex } from './schema';
import { assertAdmin } from './storageAdmin';
import { procedure } from './runtime';

type Context = GencowCtx<GencowSchema>;
type Scope = 'public' | 'admin';
type Reference = { title: string; section: string; page: string };
type Source = {
  key: string; id: string; kind: 'faq' | 'document' | 'contact'; title: string; origin: string;
  number: string; version: string; effectiveDate: string; visibility: string;
  body: string; aliases: string[]; references: Reference[];
};
const sourceDetails = { key: v.string(), id: v.string(), kind: v.string(), title: v.string(),
  origin: v.string(), number: v.string(), version: v.string(), effectiveDate: v.string(), visibility: v.string() };

function safeScope(value: string): Scope {
  return value === 'admin' ? 'admin' : 'public';
}

function displaySource({ key, id, kind, title, origin, number, version, effectiveDate, visibility }: Source) {
  return { key, id, kind, title, origin, number, version, effectiveDate, visibility };
}

async function sources(context: Context, scope: Scope, key?: string, includeContacts = false) {
  const selectedFaq = key?.startsWith('faq:') ? key.slice(4) : undefined;
  const selectedVersion = key?.startsWith('document:') ? key.slice(9) : undefined;
  const faq = key && !selectedFaq ? [] : await context.db.select({
    id: faqs.id, title: faqs.question, body: faqs.answer, origin: faqs.reference, aliases: faqs.aliases,
  }).from(faqs).where(and(eq(faqs.status, 'published'), selectedFaq ? eq(faqs.id, selectedFaq) : undefined))
    .orderBy(asc(faqs.id));
  const versions = key && !selectedVersion ? [] : await context.db.select({
    id: documentVersions.id, title: documents.title, body: documentVersions.body,
    origin: documents.source, number: documents.documentNumber, version: documentVersions.label,
    effectiveDate: documentVersions.effectiveDate, visibility: documents.visibility,
  }).from(documentVersions).innerJoin(documents, eq(documents.id, documentVersions.documentId))
    .where(and(documentEvidenceEligibility(), scope === 'public' ? eq(documents.visibility, 'public') : undefined,
      selectedVersion ? eq(documentVersions.id, selectedVersion) : undefined)).orderBy(asc(documentVersions.id));
  const refs = faq.length && !key ? await context.db.select({
    faqId: faqDocuments.faqId, title: documents.title, section: faqDocuments.section, page: faqDocuments.page,
  }).from(faqDocuments).innerJoin(documents, eq(documents.id, faqDocuments.documentId))
    .innerJoin(documentVersions, eq(documentVersions.documentId, documents.id))
    .where(and(inArray(faqDocuments.faqId, faq.map(item => item.id)), documentEvidenceEligibility(),
      scope === 'public' ? eq(documents.visibility, 'public') : undefined)).orderBy(asc(documents.id)) : [];
  const references = new Map<string, Reference[]>();
  for (const { faqId, ...ref } of refs) {
    const list = references.get(faqId) ?? [];
    list.push(ref);
    references.set(faqId, list);
  }
  const directory = includeContacts && scope === 'admin' ? await context.db.select({
    id: contacts.id, title: contacts.task, department: contacts.department, phone: contacts.phone,
    category: contacts.category, system: contacts.system, visibility: contacts.visibility,
  }).from(contacts).where(and(isNull(contacts.archivedAt), eq(contacts.state, '사용'))).orderBy(asc(contacts.id)) : [];
  return [
    ...directory.map(({ id, title, department, phone, category, system, visibility }) => ({
      id, title, key: `contact:${id}`, kind: 'contact' as const, origin: department,
      body: [`담당 부서: ${department}`, phone && `업무용 전화회선: ${phone}`].filter(Boolean).join('\n'),
      aliases: [category, system], number: '', version: '', effectiveDate: '', visibility, references: [],
    })),
    ...faq.map(item => ({ ...item, key: `faq:${item.id}`, kind: 'faq' as const,
      number: '', version: '', effectiveDate: '', visibility: 'public', references: references.get(item.id) ?? [] })),
    ...versions.map(item => ({ ...item, key: `document:${item.id}`, kind: 'document' as const, aliases: [], references: [] })),
  ];
}

function fingerprint(source: Source) {
  return createHash('sha256').update(JSON.stringify([2, source.title, source.aliases, source.body])).digest('hex');
}

function chunks(source: Source): Chunk[] {
  return chunkDocument(source.body);
}

type Candidate = { source: Source; chunk: Chunk; ordinal: number; keyword: number; exact: boolean; vector: number | null };

export async function retrieve(context: Context, question: string, scope: Scope, provider = configuredEmbedding()) {
  const started = performance.now();
  const query = question.trim();
  const result = (hits: ReturnType<typeof rerank>, reason: string, vectorReason: string, mode: string) => ({
    hits, reason, vectorReason, mode, model: provider?.model ?? '',
    elapsedMs: Math.round((performance.now() - started) * 100) / 100,
  });
  if (!query || query.length > 300 || !/[\p{L}\p{N}]/u.test(query)) return result([], '1~300자의 검색어를 입력해 주세요.', '', 'keyword');
  const eligible = await sources(context, scope, undefined, true);
  const indexable = eligible.filter(source => source.kind !== 'contact');
  const cache = new Map<string, typeof ragIndex.$inferSelect>();
  if (provider && indexable.length) {
    const indexed = await context.db.select().from(ragIndex)
      .where(and(eq(ragIndex.model, provider.model), eq(ragIndex.state, 'ready'),
        inArray(ragIndex.sourceKey, indexable.map(source => source.key))));
    for (const entry of indexed) cache.set(entry.sourceKey, entry);
  }
  let queryVector: number[] | undefined;
  let vectorReason = provider ? '' : '로컬 임베딩 모델을 설정하지 않았습니다.';
  if (provider) {
    if (!indexable.some(source => cache.get(source.key)?.fingerprint === fingerprint(source))) {
      vectorReason = '현재 모델의 유효한 벡터 색인이 없습니다.';
    } else {
      try { [queryVector] = await provider.embed([query]); }
      catch { vectorReason = '로컬 임베딩 호출에 실패했습니다. 키워드로 검색했습니다.'; }
    }
  }
  const candidates: Candidate[] = [];
  for (const source of eligible) {
    const parts = chunks(source);
    const index = queryVector ? cache.get(source.key) : undefined;
    const vectors = index?.fingerprint === fingerprint(source) && index.vectors.length === parts.length ? index.vectors : undefined;
    parts.forEach((chunk, ordinal) => {
      const lexical = lexicalMatch(query, [chunk.text, ...source.aliases].join(' '), source.title);
      const vector = vectors && queryVector ? cosine(queryVector, vectors[ordinal]) : null;
      if (lexical.value > 0 || (vector !== null && vector > 0)) candidates.push({
        source, chunk, ordinal, keyword: lexical.value, exact: lexical.exact, vector,
      });
    });
  }
  const hasVectors = candidates.some(candidate => candidate.vector !== null);
  if (queryVector && !hasVectors) vectorReason = '비교 가능한 벡터가 없습니다. 키워드 결과만 표시합니다.';
  const hits = rerank(candidates);
  return result(hits, hits.length ? '' : eligible.length ? '검색어와 관련된 근거를 찾지 못했습니다.' : '이 범위에 검색 가능한 자료가 없습니다.',
    vectorReason, hasVectors ? 'hybrid' : 'keyword');
}

function rerank(candidates: Candidate[]) {
  const ranks = new Map<Candidate, number>();
  const add = (items: Candidate[]) => items.slice(0, 80).forEach((item, index) => {
    ranks.set(item, (ranks.get(item) ?? 0) + 1 / (60 + index + 1));
  });
  add(candidates.filter(x => x.keyword > 0).sort((a, b) => b.keyword - a.keyword));
  add(candidates.filter(x => x.vector !== null && x.vector > 0).sort((a, b) => b.vector! - a.vector!));
  const ranked = [...ranks].map(([hit, base]) => ({ hit, score: base + (hit.exact ? 0.02 : 0) }))
    .sort((a, b) => b.score - a.score || a.hit.source.key.localeCompare(b.hit.source.key) || a.hit.ordinal - b.hit.ordinal);
  const counts = new Map<string, number>();
  return ranked.flatMap(({ hit, score }) => {
    const count = counts.get(hit.source.key) ?? 0;
    if (count >= (hit.source.kind === 'faq' ? 1 : 3)) return [];
    counts.set(hit.source.key, count + 1);
    return [{ ...displaySource(hit.source), chunk: hit.chunk.text, section: hit.chunk.section,
      ordinal: hit.ordinal + 1, references: hit.source.references, keyword: hit.keyword,
      vector: hit.vector ?? undefined, score }];
  }).slice(0, 12);
}

export const ragSearch = procedure.mutation.name('rag.search')
  .input(v.object({ question: v.string(), scope: v.string() }))
  .output(v.object({
    hits: v.array(v.object({ ...sourceDetails, chunk: v.string(), section: v.string(), ordinal: v.number(),
      references: v.array(v.object({ title: v.string(), section: v.string(), page: v.string() })),
      keyword: v.number(), vector: v.optional(v.number()), score: v.number() })),
    reason: v.string(), vectorReason: v.string(), mode: v.string(), model: v.string(), elapsedMs: v.number(),
  }))
  .handler(({ context, input }) => {
    assertAdmin(context.auth.requireAuth().email);
    return retrieve(context, input.question, safeScope(input.scope));
  });

export const ragStatus = procedure.query.name('rag.status')
  .input(v.object({ page: v.number() }))
  .output(v.object({ model: v.string(), hasMore: v.boolean(), items: v.array(v.object({
    ...sourceDetails, state: v.string(), error: v.string(),
  })) }))
  .handler(async ({ context, input }) => {
    assertAdmin(context.auth.requireAuth().email);
    const provider = configuredEmbedding();
    const all = await sources(context, 'admin');
    const start = Math.max(0, Math.min(10_000, Math.trunc(input.page))) * 25;
    const eligible = all.slice(start, start + 25);
    const existing = provider && eligible.length ? await context.db.select({
      sourceKey: ragIndex.sourceKey, fingerprint: ragIndex.fingerprint, state: ragIndex.state, error: ragIndex.error,
    }).from(ragIndex).where(and(eq(ragIndex.model, provider.model), inArray(ragIndex.sourceKey, eligible.map(source => source.key)))) : [];
    const index = new Map(existing.map(item => [item.sourceKey, item]));
    return { model: provider?.model ?? '', hasMore: all.length > start + 25, items: eligible.map(source => {
      const entry = index.get(source.key);
      const current = entry?.fingerprint === fingerprint(source) ? entry : undefined;
      return { ...displaySource(source), state: current?.state ?? 'pending', error: current?.error ?? '' };
    }) };
  });

export async function indexSource(context: Context, key: string, provider = configuredEmbedding()) {
  if (!provider) return { ok: false, message: '로컬 임베딩 모델이 설정되어 있지 않습니다.' };
  const [source] = await sources(context, 'admin', key);
  if (!source) return { ok: false, message: '검색 가능한 원본을 찾지 못했습니다.' };
  const signature = fingerprint(source);
  const parts = chunks(source);
  const vectors: number[][] = [];
  let error = '';
  try {
    for (let i = 0; i < parts.length; i += 16) {
      const input = parts.slice(i, i + 16).map(part => [source.title, ...source.aliases, part.text].join('\n'));
      vectors.push(...await provider.embed(input));
    }
    if (!vectors.length || vectors.length !== parts.length || vectors.some(vector => vector.length !== vectors[0].length)) {
      throw new Error('INVALID_EMBEDDINGS');
    }
  } catch {
    error = '로컬 모델에서 임베딩을 생성하지 못했습니다. 모델 설정과 입력 한도를 확인한 후 재처리해 주세요.';
  }
  const [live] = await sources(context, 'admin', key);
  if (!live || fingerprint(live) !== signature) return { ok: false, message: '처리 중 원본이 변경되었습니다.' };
  const fields = { fingerprint: signature, model: provider.model, state: error ? 'failed' : 'ready',
    vectors: error ? [] : vectors, error, updatedAt: new Date() };
  await context.db.insert(ragIndex).values({
    ...fields, sourceKey: key, faqId: source.kind === 'faq' ? source.id : null,
    versionId: source.kind === 'document' ? source.id : null,
  }).onConflictDoUpdate({ target: ragIndex.sourceKey, set: fields });
  context.realtime.invalidate('rag.status');
  return { ok: !error, message: error || `${vectors.length}개 청크의 벡터를 저장했습니다.` };
}

export const ragReindex = procedure.mutation.name('rag.reindex')
  .input(v.object({ key: v.string() })).output(v.object({ ok: v.boolean(), message: v.string() }))
  .handler(({ context, input }) => {
    assertAdmin(context.auth.requireAuth().email);
    return indexSource(context, input.key);
  });
