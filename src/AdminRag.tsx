import { useState, type FormEvent } from 'react';
import { useMutation, useQuery } from '@gencow/react';
import { api } from './gencow/api';
import type { RagSearchOutputResult } from './gencow/operations.d.ts';

export default function AdminRag() {
  const [question, setQuestion] = useState('');
  const [scope, setScope] = useState('public');
  const [page, setPage] = useState(0);
  const [result, setResult] = useState<{ question: string; scope: string; data: RagSearchOutputResult }>();
  const [message, setMessage] = useState('');
  const [searchError, setSearchError] = useState(false);
  const query = useMutation(api.rag.search);
  const index = useMutation(api.rag.reindex);
  const status = useQuery(api.rag.status, { page });

  async function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!question.trim() || query.isPending) return;
    setResult(undefined);
    setSearchError(false);
    try {
      const data = await query.mutate({ question, scope });
      setResult({ question, scope, data });
    } catch { setSearchError(true); }
  }

  async function reindex(key: string) {
    setMessage('');
    try {
      const response = await index.mutate({ key });
      setMessage(response.message);
      await status.refetch();
    } catch { setMessage('색인 처리를 완료하지 못했습니다. 모델 설정을 확인한 후 재처리해 주세요.'); }
  }

  return <section className="faq-admin" aria-labelledby="rag-title">
    <h2 id="rag-title">RAG 검색 테스트</h2>
    <form className="faq-admin-card" onSubmit={search}>
      <div className="faq-admin-fields">
        <label>입력 질문<input value={question} onChange={event => setQuestion(event.target.value)} maxLength={300} required /></label>
        <label>검색 권한 범위<select value={scope} onChange={event => setScope(event.target.value)}>
          <option value="public">일반 사용자 공개 범위</option><option value="admin">관리자 · 내부 자료 포함</option>
        </select></label>
      </div>
      <button className="admin-primary" type="submit" disabled={query.isPending}>{query.isPending ? '검색 중…' : '검색 테스트'}</button>
    </form>
    {searchError && <p role="alert">검색 요청을 처리하지 못했습니다. 연결 상태와 관리자 권한을 확인해 주세요.</p>}
    {result && <section className="faq-admin-card">
      <h3>검색 결과</h3>
      <dl className="documents-meta">
        <dt>질문</dt><dd>{result.question}</dd>
        <dt>공개 범위</dt><dd>{result.scope === 'admin' ? '관리자 · 내부 포함' : '일반 사용자 공개 범위'}</dd>
        <dt>검색 방식</dt><dd>{result.data.mode === 'hybrid' ? '키워드 + 벡터 · 통합 재정렬' : '키워드 · 관련성 재정렬'}</dd>
        <dt>임베딩 모델</dt><dd>{result.data.model || '미설정'}</dd>
        <dt>처리 시간</dt><dd>{result.data.elapsedMs} ms</dd>
      </dl>
      {result.data.vectorReason && <p role="status">{result.data.vectorReason}</p>}
      {result.data.reason && <p role="status">{result.data.reason}</p>}
      {(result.scope === 'admin' ? ['faq', 'document', 'contact'] : ['faq', 'document']).map(kind => <section key={kind}>
        <h4>{{ faq: '검색된 FAQ', document: '검색된 참고문서', contact: '검색된 담당업무·연락처' }[kind]}</h4>
        {!result.data.hits.some(hit => hit.kind === kind) && <p>검색 결과 없음</p>}
        {result.data.hits.filter(hit => hit.kind === kind).map(hit => <article key={`${hit.key}:${hit.ordinal}`} className="document-version">
          <strong>{hit.title}</strong>
          <p>{[hit.origin, hit.number, hit.version && `버전 ${hit.version}`, hit.effectiveDate, hit.section,
            kind === 'document' && `청크 ${hit.ordinal}`].filter(Boolean).join(' · ')}</p>
          <p>재정렬 {hit.score.toFixed(4)} · 키워드 {hit.keyword.toFixed(3)}
            {hit.vector !== undefined && ` · 코사인 유사도 ${hit.vector.toFixed(3)}`}</p>
          <pre>{hit.chunk}</pre>
          {!!hit.references.length && <ul>{hit.references.map((reference, i) => <li key={i}>
            {[reference.title, reference.section, reference.page && `페이지 ${reference.page}`].filter(Boolean).join(' · ')}
          </li>)}</ul>}
        </article>)}
      </section>)}
    </section>}
    <section className="faq-admin-card">
      <h3>벡터 색인과 재처리</h3>
      <p>{status.data?.model || '로컬 임베딩 모델 미설정'}</p>
      {message && <p role="status">{message}</p>}
      {status.error && <p role="alert">색인 상태를 불러오지 못했습니다.</p>}
      {status.isLoading && <p role="status">색인 상태를 불러오는 중입니다.</p>}
      <div className="faq-admin-scroll"><table>
        <thead><tr><th>검색 원본</th><th>유형</th><th>색인 상태</th><th>관리</th></tr></thead>
        <tbody>{status.data?.items.map(source => <tr key={source.key}><td>{source.title}</td>
          <td>{source.kind === 'faq' ? 'FAQ' : '참고문서'}</td>
          <td>{source.state === 'ready' ? '완료' : source.state === 'failed' ? `실패 · ${source.error}` : '대기'}</td>
          <td><button type="button" disabled={!status.data?.model || index.isPending}
            onClick={() => void reindex(source.key)}>{source.state === 'pending' ? '색인 생성' : '재처리'}</button></td>
        </tr>)}</tbody>
      </table></div>
      <div className="faq-admin-actions">
        <button type="button" disabled={!page} onClick={() => setPage(page - 1)}>이전</button>
        <button type="button" disabled={!status.data?.hasMore} onClick={() => setPage(page + 1)}>다음</button>
      </div>
    </section>
  </section>;
}
