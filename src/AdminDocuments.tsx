import { useState, type FormEvent } from 'react';
import { useMutation, useQuery } from '@gencow/react';
import { api } from './gencow/api';
import type { DocumentsListOutputResult } from './gencow/operations.d.ts';
import { apiClient } from './lib/apiClient';

type Document = DocumentsListOutputResult['items'][number];
const fields = {
  title: '문서명', type: '문서 유형', documentNumber: '문서·공문번호', category: '관련 문의 유형',
  department: '소관 부서', source: '출처', location: '열람 경로', remarks: '비고',
} as const;
const initial = {
  title: '', type: '', documentNumber: '', category: '', department: '',
  source: '', location: '', visibility: 'internal', remarks: '',
};
const knownTypes = ['규정', '지침', '공문', '매뉴얼', '기타'];
const parsingLabels: Record<string, string> = { ready: '본문 준비 완료', failed: '파싱 실패', reference: '참조 전용' };

export function DocumentEditor({ mode, document, onSaved, onClose }: {
  mode: 'new' | 'edit' | 'version'; document?: Document;
  onSaved: (item: { id: string; title: string }) => void; onClose: () => void;
}) {
  const [values, setValues] = useState(() => document ?? initial);
  const [method, setMethod] = useState('manual');
  const [textKind, setTextKind] = useState('original');
  const [body, setBody] = useState('');
  const [label, setLabel] = useState(mode === 'version' ? '' : '1');
  const [date, setDate] = useState(new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(new Date()));
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const { mutate: save } = useMutation(api.documents.save);
  const { mutate: edit } = useMutation(api.documents.edit);
  const { mutate: upload } = useMutation(api.documents.upload);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setErrors([]);
    setBusy(true);
    try {
      const { title, type, documentNumber, category, department, source, location, visibility, remarks } = values;
      const metadata = { title, type, documentNumber, category, department, source, location, visibility, remarks };
      if (mode === 'edit' && document) {
        const result = await edit({ id: document.id, revision: document.revision, metadata });
        if (result.ok && result.id) onSaved({ id: result.id, title });
        else setErrors([result.message]);
        return;
      }
      const common = { documentId: document?.id, revision: document?.revision, label, effectiveDate: date, method, textKind, body, metadata };
      if (method !== 'file') {
        const result = await save(common);
        if (result.ok && result.id) onSaved({ id: result.id, title });
        else setErrors([result.message]);
        return;
      }
      if (!files.length || files.length > 20) {
        setErrors(['한 번에 1~20개 파일을 선택해 주세요.']);
        return;
      }
      const failures: string[] = [];
      const remaining: File[] = [];
      const saved: { id: string; title: string }[] = [];
      for (const file of files) {
        const name = title.trim() || file.name.replace(/\.[^.]+$/, '');
        try {
          const result = await upload({ file, payload: JSON.stringify({ ...common, body: '', metadata: { ...metadata, title: name } }) });
          if (result.ok && result.id) saved.push({ id: result.id, title: name });
          else { failures.push(`${file.name} · ${result.message}`); remaining.push(file); }
        } catch { failures.push(`${file.name} · 업로드 오류`); remaining.push(file); }
      }
      if (failures.length) {
        setFiles(remaining);
        setErrors(saved.length ? [`${saved.length}건을 등록했습니다. 실패한 파일만 다시 시도할 수 있습니다.`, ...failures] : failures);
      } else if (saved.length) {
        // Bulk creation also exposes every newly registered document to a linking form.
        saved.forEach(onSaved);
      }
    } catch {
      setErrors(['문서를 저장하지 못했습니다. 잠시 뒤 다시 시도해 주세요.']);
    } finally { setBusy(false); }
  }

  return <form className="faq-admin-card" onSubmit={submit}>
    <h3>{mode === 'version' ? '신규 버전 등록' : mode === 'edit' ? '문서 정보 수정' : '참고문서 등록'}</h3>
    <fieldset disabled={busy} className="documents-fieldset">
      {mode !== 'version' && <div className="faq-admin-fields">
        {Object.entries(fields).map(([field, label]) => {
          const key = field as keyof typeof fields;
          const autoTitle = mode === 'new' && method === 'file';
          return <label key={field}>{label}<input value={values[key]} maxLength={2000}
            placeholder={key === 'title' && autoTitle ? '비워 두면 파일명 사용' : undefined}
            list={key === 'type' ? 'document-types' : undefined}
            required={key === 'type' || (key === 'title' && !autoTitle)}
            onChange={event => setValues(current => ({ ...current, [key]: event.target.value }))} /></label>;
        })}
        <datalist id="document-types">{knownTypes.map(type => <option key={type} value={type} />)}</datalist>
        <label>공개 범위<select value={values.visibility} onChange={event => setValues(current => ({ ...current, visibility: event.target.value }))}>
          <option value="internal">내부</option><option value="public">공개 자료</option>
        </select></label>
      </div>}
      {mode !== 'edit' && <>
        <div className="faq-admin-fields">
          <label>등록 방식<select value={method} onChange={event => { setMethod(event.target.value); setFiles([]); }}>
            <option value="manual">본문 입력</option><option value="file">파일 업로드</option><option value="reference">참조 정보만 등록</option>
          </select></label>
          <label>버전 이름<input value={label} maxLength={80} required onChange={event => setLabel(event.target.value)} /></label>
          <label>시행일<input type="date" value={date} required onChange={event => setDate(event.target.value)} /></label>
          {method === 'manual' && <label>본문 종류<select value={textKind} onChange={event => setTextKind(event.target.value)}>
            <option value="original">원문</option><option value="summary">관리자 요약</option>
          </select></label>}
        </div>
        {method === 'manual' && <label className="documents-body">본문<textarea value={body} maxLength={500000} required
          onChange={event => setBody(event.target.value)} /></label>}
        {method === 'file' && <>
          <label>원본 파일 <input type="file" accept=".pdf,.hwpx,.docx,.txt,.md,.hwp" multiple={mode === 'new'}
            onChange={event => setFiles(Array.from(event.target.files ?? []))} /></label>
          <p>PDF, HWPX, DOCX, UTF-8 TXT·Markdown · 파일당 10MB. HWP는 PDF/HWPX로 변환하거나 본문을 직접 입력해 주세요.</p>
        </>}
      </>}
      <div className="faq-admin-actions">
        <button className="admin-primary" type="submit">{busy ? '처리 중…' : '저장'}</button>
        <button type="button" onClick={onClose}>취소</button>
      </div>
    </fieldset>
    {!!errors.length && <ul role="alert">{errors.map((error, index) => <li key={index}>{error}</li>)}</ul>}
  </form>;
}

export default function AdminDocuments() {
  const [search, setSearch] = useState('');
  const [type, setType] = useState('');
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState<string>();
  const [editor, setEditor] = useState<'new' | 'edit' | 'version'>();
  const [confirm, setConfirm] = useState(false);
  const [message, setMessage] = useState('');
  const [original, setOriginal] = useState<{ id: string; url: string }>();
  const list = useQuery(api.documents.list, { search, type, page });
  const detail = useQuery(api.documents.detail, selected ? { id: selected } : 'skip');
  const archive = useMutation(api.documents.archive);
  const activate = useMutation(api.documents.activate);
  const retry = useMutation(api.documents.retry);
  const open = useMutation(api.documents.original);
  const doc = detail.data?.document;
  const statusByDocument = new Map(list.data?.statuses.map(item => [item.id, item.status]));

  async function action(run: () => Promise<{ message: string }>) {
    try {
      setMessage((await run()).message);
      await Promise.all([list.refetch(), detail.refetch()]);
    } catch { setMessage('작업을 완료하지 못했습니다. 다시 시도해 주세요.'); }
  }

  return <section className="faq-admin" aria-labelledby="documents-admin-title">
    <h2 id="documents-admin-title">참고문서 관리</h2>
    <div className="faq-admin-toolbar">
      <label>문서 검색 <input type="search" value={search} onChange={event => { setSearch(event.target.value); setPage(0); }} /></label>
      <label>문서 유형 <select value={type} onChange={event => { setType(event.target.value); setPage(0); }}>
        <option value="">전체</option>{list.data?.types.map(value => <option key={value}>{value}</option>)}
      </select></label>
      <button className="admin-primary" type="button" onClick={() => setEditor('new')}>문서 등록</button>
    </div>
    {message && <p role="status">{message}</p>}
    {editor && (editor === 'new' || doc) && <DocumentEditor key={`${editor}:${doc?.id ?? ''}`} mode={editor}
      document={editor === 'new' ? undefined : doc} onClose={() => setEditor(undefined)}
      onSaved={item => { setSelected(item.id); setEditor(undefined); setMessage('저장했습니다. 상세 화면에서 버전과 파싱 결과를 확인할 수 있습니다.'); void list.refetch(); if (selected) void detail.refetch(); }} />}
    {list.error && <p role="alert">문서 목록을 불러오지 못했습니다.</p>}
    {list.isLoading && <p role="status">문서 목록을 불러오는 중입니다.</p>}
    {list.data && <div className="faq-admin-scroll"><table>
      <thead><tr><th>문서명</th><th>유형</th><th>공문번호</th><th>소관 부서</th><th>최신 버전 처리</th></tr></thead>
      <tbody>{list.data.items.map(item => <tr key={item.id}>
        <td><button type="button" onClick={() => { setSelected(item.id); setEditor(undefined); setConfirm(false); setOriginal(undefined); }}>{item.title}</button></td>
        <td>{item.type}</td><td>{item.documentNumber}</td><td>{item.department}</td>
        <td>{parsingLabels[statusByDocument.get(item.id) ?? ''] ?? '—'}</td>
      </tr>)}</tbody>
    </table>{!list.data.items.length && <p>등록된 참고문서가 없습니다.</p>}</div>}
    <div className="faq-admin-actions">
      <button type="button" disabled={!page} onClick={() => setPage(page - 1)}>이전</button>
      <span>{page + 1} 페이지</span>
      <button type="button" disabled={!list.data?.hasMore} onClick={() => setPage(page + 1)}>다음</button>
    </div>
    {detail.error && <p role="alert">문서 상세를 불러오지 못했습니다.</p>}
    {doc && detail.data && <section className="faq-admin-card">
      <h3>{doc.title}</h3>
      <dl className="documents-meta">
        <dt>문서 ID</dt><dd>{doc.id}</dd>
        <dt>공개 범위</dt><dd>{doc.visibility === 'public' ? '공개 자료' : '내부'}</dd>
        {Object.entries(fields).filter(([key]) => key !== 'title').map(([key, label]) =>
          <div key={key}><dt>{label}</dt><dd>{doc[key as keyof typeof fields] || '—'}</dd></div>)}
      </dl>
      <div className="faq-admin-actions">
        <button type="button" onClick={() => setEditor('edit')}>문서 정보 수정</button>
        <button type="button" onClick={() => setEditor('version')}>신규 버전 등록</button>
        {!confirm && <button type="button" onClick={() => setConfirm(true)}>문서 삭제</button>}
        {confirm && <>
          <button type="button" disabled={archive.isPending} onClick={() => action(async () => {
            const result = await archive.mutate({ id: doc.id, revision: doc.revision });
            if (result.ok) { setSelected(undefined); setEditor(undefined); setConfirm(false); }
            return result;
          })}>연결 해제 및 삭제 확인</button>
          <button type="button" onClick={() => setConfirm(false)}>취소</button>
        </>}
      </div>
      <h4>연결된 FAQ</h4>
      {detail.data.linkedFaqs.length
        ? <ul>{detail.data.linkedFaqs.map(faq => <li key={faq.id}>{faq.question}</li>)}</ul>
        : <p>연결된 FAQ가 없습니다.</p>}
      <h4>버전</h4>
      {detail.data.versions.map(version => <article key={version.id} className="document-version">
        <strong>{version.label} · {version.current ? '현행' : '비현행'} · 시행일 {version.effectiveDate}</strong>
        <p>{version.parsingStatus === 'ready' ? '본문 준비 완료' : version.parsingStatus === 'failed' ? `파싱 실패 · ${version.parsingError}` : '참조 전용'}
          {version.filename && ` · ${version.filename}`}</p>
        <div className="faq-admin-actions">
          {version.filename && <button type="button" disabled={open.isPending} onClick={() => void action(async () => {
            const result = await open.mutate({ id: version.id });
            if (result.url) {
              const url = new URL(result.url, apiClient.baseUrl);
              if (['http:', 'https:'].includes(url.protocol)) {
                setOriginal({ id: version.id, url: url.href });
                return { message: '1분 동안 원본을 열 수 있습니다.' };
              }
            }
            return { message: '원본을 열 수 없습니다.' };
          })}>원본 열람 링크 발급</button>}
          {original?.id === version.id && <a href={original.url} target="_blank" rel="noreferrer">원본 열기</a>}
          {version.parsingStatus === 'failed' && <button type="button" disabled={retry.isPending}
            onClick={() => action(() => retry.mutate({ id: version.id }))}>파싱 재처리</button>}
          {!version.current && version.parsingStatus !== 'failed' && <button type="button" disabled={activate.isPending}
            onClick={() => action(() => activate.mutate({ id: doc.id, revision: doc.revision, versionId: version.id }))}>현행 지정</button>}
        </div>
        {version.body && <details><summary>{version.textKind === 'summary' ? '관리자 요약' : '원문 텍스트'}</summary><pre>{version.body}</pre></details>}
      </article>)}
    </section>}
  </section>;
}
