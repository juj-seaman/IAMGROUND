import { useState, type FormEvent } from 'react';
import { useMutation, useQuery } from '@gencow/react';
import { faqFields, normalizeQuestion, validateFaq, type FaqValues } from '../gencow/faqFields';
import { api } from './gencow/api';
import type { AdminFaqListOutputResult } from './gencow/operations.d.ts';
import { apiClient } from './lib/apiClient';
import { downloadFaqWorkbook, mapFaqColumns, readFaqWorkbook } from './lib/faqWorkbook';
import { DocumentEditor } from './AdminDocuments';
import { ContactPicker } from './AdminContacts';
import './admin-faq.css';

type FaqRow = AdminFaqListOutputResult['items'][number];
type Workbook = Awaited<ReturnType<typeof readFaqWorkbook>>;
type Match = { id: string; revision: number; question: string };
type ImportRow = { number: number; values: FaqValues; errors: string[]; match?: Match };

const blank: FaqValues = { category: '', question: '', answer: '', department: '', reference: '', phone: '', remarks: '' };
const statuses: Record<string, string> = { draft: '임시 저장', published: '공개 승인', inactive: '비활성', review: '검토 필요' };
type DocumentLink = { documentId: string; title: string; section: string; page: string };

function LinkedDocuments({ links, onChange }: { links: DocumentLink[]; onChange: (links: DocumentLink[]) => void }) {
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);
  const options = useQuery(api.documents.list, { search, type: '', page });
  return <fieldset className="documents-fieldset">
    <legend>연결 참고문서</legend>
    {links.map(link => <div className="faq-admin-fields" key={link.documentId}>
      <strong>{link.title}</strong>
      <label>관련 조항<input maxLength={300} value={link.section} onChange={event => onChange(links.map(row =>
        row.documentId === link.documentId ? { ...row, section: event.target.value } : row))} /></label>
      <label>관련 페이지<input maxLength={80} value={link.page} onChange={event => onChange(links.map(row =>
        row.documentId === link.documentId ? { ...row, page: event.target.value } : row))} /></label>
      <button type="button" onClick={() => onChange(links.filter(row => row.documentId !== link.documentId))}>연결 해제</button>
    </div>)}
    <label>기존 문서 검색 <input type="search" value={search}
      onChange={event => { setSearch(event.target.value); setPage(0); }} /></label>
    {options.error && <p role="alert">참고문서를 조회하지 못했습니다.</p>}
    <ul>{options.data?.items.map(doc => <li key={doc.id}>
      <button type="button" disabled={links.some(link => link.documentId === doc.id)}
        onClick={() => onChange([...links, { documentId: doc.id, title: doc.title, section: '', page: '' }])}>{doc.title} 연결</button>
    </li>)}</ul>
    <div className="faq-admin-actions">
      <button type="button" disabled={!page} onClick={() => setPage(page - 1)}>이전 문서</button>
      <button type="button" disabled={!options.data?.hasMore} onClick={() => setPage(page + 1)}>다음 문서</button>
    </div>
  </fieldset>;
}

function FaqImport({ onSaved }: { onSaved: (message: string) => void }) {
  const [workbook, setWorkbook] = useState<Workbook>();
  const [columns, setColumns] = useState<number[]>([]);
  const [rows, setRows] = useState<ImportRow[]>([]);
  const [replacements, setReplacements] = useState<number[]>([]);
  const [message, setMessage] = useState('');
  const [reading, setReading] = useState(false);
  const { mutate: preview, isPending: previewing } = useMutation(api.adminFaq.preview);
  const { mutate: save, isPending: saving } = useMutation(api.adminFaq.save);
  const busy = reading || previewing || saving;

  async function read(file: File | undefined) {
    setWorkbook(undefined);
    setRows([]);
    setMessage('');
    if (!file) return;
    setReading(true);
    try {
      const result = await readFaqWorkbook(file);
      setWorkbook(result);
      setColumns(result.columns);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '파일을 읽지 못했습니다.');
    } finally {
      setReading(false);
    }
  }

  async function showPreview() {
    if (!workbook) return;
    setRows([]);
    setReplacements([]);
    setMessage('');
    const mapped = columns.filter(index => index >= 0);
    if (columns.some((index, i) => index < 0 && faqFields[i].required) || new Set(mapped).size !== mapped.length) {
      setMessage('필수 열을 지정하고 같은 열을 중복 선택하지 마세요.');
      return;
    }
    const seen = new Set<string>();
    const parsed = workbook.rows.slice(workbook.header + 1).flatMap((cells, index) => {
      if (!cells.some(cell => cell.text || cell.invalid)) return [];
      const values = { ...blank };
      faqFields.forEach(({ key }, i) => { values[key] = cells[columns[i]]?.text ?? ''; });
      const errors = validateFaq(values);
      const key = normalizeQuestion(values.question);
      if (columns.some(column => cells[column]?.invalid)) errors.push('수식 또는 오류 셀을 일반 텍스트로 바꿔 주세요.');
      if (key && seen.has(key)) errors.push('파일 안에 같은 질문이 있습니다.');
      if (key) seen.add(key);
      return [{ number: index + workbook.header + 2, values, errors }];
    });
    try {
      const { matches } = await preview({ questions: parsed.filter(row => !row.errors.length).map(row => row.values.question) });
      const existing = new Map(matches.map(match => [match.key, match]));
      setRows(parsed.map(row => ({ ...row, match: existing.get(normalizeQuestion(row.values.question)) })));
      if (!parsed.length) setMessage('등록할 행이 없습니다.');
    } catch {
      setMessage('기존 FAQ를 확인하지 못했습니다.');
    }
  }

  const selected = rows.filter(row => !row.errors.length && (!row.match || replacements.includes(row.number)));
  const rejected = rows.filter(row => row.errors.length);

  async function downloadErrors() {
    try {
      await downloadFaqWorkbook(rejected.map(row => row.values), 'FAQ-오류내역.xlsx',
        rejected.map(row => ({ row: row.number, reason: row.errors.join(' ') })));
    } catch {
      setMessage('오류 내역을 다운로드하지 못했습니다.');
    }
  }

  async function importRows() {
    setMessage('');
    try {
      const result = await save({ changes: selected.map(row => ({
        values: row.values, id: row.match?.id, revision: row.match?.revision, status: 'draft',
      })) });
      if (!result.ok) {
        setMessage(result.message);
        return;
      }
      setRows([]);
      setWorkbook(undefined);
      onSaved(result.message);
    } catch {
      setMessage('가져오기에 실패했습니다. 다시 미리보기로 확인해 주세요.');
    }
  }

  return <details className="faq-admin-card">
    <summary>엑셀 가져오기</summary>
    <p>첫 시트의 데이터를 읽습니다. 추가하거나 덮어쓴 행은 검토할 수 있도록 임시 저장합니다.</p>
    <label>XLSX 파일 <input type="file" accept=".xlsx" disabled={busy}
      onChange={event => {
        const file = event.target.files?.[0];
        event.target.value = '';
        void read(file);
      }} /></label>
    {workbook && <>
      <div className="faq-admin-fields">
        <label>헤더 행 <select value={workbook.header} disabled={busy} onChange={event => {
          const header = Number(event.target.value);
          setWorkbook({ ...workbook, header });
          setRows([]);
          setColumns(mapFaqColumns(workbook.rows[header]));
        }}>
          {workbook.rows.slice(Math.max(0, workbook.rows.length - 201), 15).map((_row, i) => {
            const index = i + Math.max(0, workbook.rows.length - 201);
            return <option key={index} value={index}>{index + 1}행</option>;
          })}
        </select></label>
        {faqFields.map(({ key, label }, index) => <label key={key}>{label}
          <select value={columns[index]} disabled={busy} onChange={event => {
            setRows([]);
            setColumns(current => current.map((column, i) => i === index ? Number(event.target.value) : column));
          }}>
            <option value={-1}>선택 안 함</option>
            {workbook.rows[workbook.header].map((cell, column) =>
              <option key={column} value={column}>{column + 1}열 · {cell.text || '제목 없음'}</option>)}
          </select>
        </label>)}
      </div>
      <button type="button" disabled={busy} onClick={showPreview}>미리보기</button>
    </>}
    {rows.length > 0 && <>
      <div className="faq-admin-scroll"><table>
        <thead><tr><th scope="col">행</th>{faqFields.map(({ key, label }) => <th scope="col" key={key}>{label}</th>)}<th scope="col">처리</th></tr></thead>
        <tbody>{rows.map(row => <tr key={row.number}>
          <td>{row.number}</td>{faqFields.map(({ key }) => <td key={key}>{row.values[key]}</td>)}
          <td>{row.errors.length ? row.errors.join(' ') : row.match
            ? <label><input type="checkbox" checked={replacements.includes(row.number)} disabled={busy}
                onChange={event => setReplacements(current => event.target.checked
                  ? [...current, row.number] : current.filter(number => number !== row.number))} /> 기존 항목 수정</label>
            : '신규 등록'}</td>
        </tr>)}</tbody>
      </table></div>
      <button className="admin-primary" type="button" disabled={busy || !selected.length} onClick={importRows}>
        {selected.length}건 임시 저장
      </button>
      {rejected.length > 0 && <button type="button" disabled={busy} onClick={downloadErrors}>오류 내역 다운로드</button>}
    </>}
    {message && <p role="alert">{message}</p>}
  </details>;
}

export default function AdminFaq() {
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);
  const [editor, setEditor] = useState<FaqRow | 'new'>();
  const [values, setValues] = useState(blank);
  const [status, setStatus] = useState('draft');
  const [contactOverride, setContact] = useState<string>();
  const [linksOverride, setLinks] = useState<DocumentLink[]>();
  const [createDocument, setCreateDocument] = useState(false);
  const [deleting, setDeleting] = useState<FaqRow>();
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [exporting, setExporting] = useState(false);
  const list = useQuery(api.adminFaq.list, { search, page });
  const existingLinks = useQuery(api.documents.faqLinks, editor && editor !== 'new' ? { id: editor.id } : 'skip');
  const links = linksOverride ?? existingLinks.data?.items ?? [];
  const linksReady = editor === 'new' || Boolean(existingLinks.data && !existingLinks.error);
  const { mutate: save, isPending: saving } = useMutation(api.adminFaq.save);
  const { mutate: remove, isPending: removing } = useMutation(api.adminFaq.delete);

  function edit(row: FaqRow | 'new') {
    setEditor(row);
    setContact(undefined);
    setLinks(undefined);
    setCreateDocument(false);
    const fields = { ...blank };
    if (row !== 'new') for (const { key } of faqFields) fields[key] = row[key];
    setValues(fields);
    setStatus(row === 'new' || row.status === 'published' ? 'draft' : row.status);
    setError('');
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editor || !linksReady) return;
    setError('');
    setNotice('');
    const errors = validateFaq(values);
    if (errors.length) {
      setError(errors.join(' '));
      return;
    }
    try {
      const result = await save({ changes: [{ values, id: editor === 'new' ? undefined : editor.id,
        revision: editor === 'new' ? undefined : editor.revision, status, contactId: contactOverride,
        links: linksOverride?.map(({ documentId, section, page }) => ({ documentId, section, page })) }] });
      if (!result.ok) {
        setError(result.message);
        return;
      }
      setEditor(undefined);
      setNotice(result.message);
      await list.refetch();
    } catch {
      setError('저장하지 못했습니다. 접속 상태를 확인해 주세요.');
    }
  }

  async function deleteSelected() {
    if (!deleting) return;
    setError('');
    setNotice('');
    try {
      const result = await remove({ id: deleting.id, revision: deleting.revision });
      if (!result.ok) {
        setError('FAQ가 이미 변경되었습니다. 새로고침 후 다시 확인해 주세요.');
        return;
      }
      if (editor !== undefined && editor !== 'new' && editor.id === deleting.id) setEditor(undefined);
      setDeleting(undefined);
      setNotice('FAQ를 삭제했습니다.');
      setPage(0);
      await list.refetch();
    } catch {
      setError('FAQ를 삭제하지 못했습니다.');
    }
  }

  async function exportWorkbook(template: boolean) {
    setExporting(true);
    setError('');
    try {
      const items = template ? [] : (await apiClient.call.query(api.adminFaq.export, {})).items;
      await downloadFaqWorkbook(items, template ? 'FAQ-표준양식.xlsx' : 'FAQ-목록.xlsx');
    } catch {
      setError('엑셀을 다운로드하지 못했습니다.');
    } finally {
      setExporting(false);
    }
  }

  return <section className="faq-admin" aria-labelledby="faq-title">
    <h2 id="faq-title">FAQ 관리</h2>
    <div className="faq-admin-toolbar">
      <label>FAQ 검색 <input type="search" value={search} maxLength={300}
        placeholder="질문, 답변, 유형, 부서" onChange={event => { setSearch(event.target.value); setPage(0); }} /></label>
      <button type="button" onClick={() => void list.refetch()}>새로고침</button>
      <button type="button" onClick={() => void exportWorkbook(true)} disabled={exporting}>7열 양식</button>
      <button type="button" onClick={() => void exportWorkbook(false)} disabled={exporting}>엑셀 다운로드</button>
      <button className="admin-primary" type="button" onClick={() => edit('new')}>FAQ 등록</button>
    </div>
    {notice && <p className="admin-success" role="status">{notice}</p>}
    {error && <p className="admin-notice" role="alert">{error}</p>}
    <FaqImport onSaved={message => { setNotice(message); setPage(0); void list.refetch(); }} />
    {editor && createDocument && <DocumentEditor mode="new" onClose={() => setCreateDocument(false)}
      onSaved={document => {
        setLinks(current => [...(current ?? links), { documentId: document.id, title: document.title, section: '', page: '' }]);
        setCreateDocument(false);
      }} />}
    {editor && <form className="faq-admin-card" onSubmit={submit}>
      <h3>{editor === 'new' ? 'FAQ 등록' : 'FAQ 수정'}</h3>
      {editor !== 'new' && <p>문의 ID {editor.id}</p>}
      <div className="faq-admin-fields">
        {faqFields.map(({ key, label, max, required }) => <label key={key}>{label}
          {key === 'answer' || key === 'remarks'
            ? <textarea value={values[key]} maxLength={max} required={required}
                onChange={event => setValues(current => ({ ...current, [key]: event.target.value }))} />
            : <input value={values[key]} maxLength={max} required={required}
                onChange={event => setValues(current => ({ ...current, [key]: event.target.value }))} />}
        </label>)}
        <label>상태 <select value={status} onChange={event => setStatus(event.target.value)}>
          {Object.entries(statuses).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select></label>
      </div>
      <ContactPicker key={editor === 'new' ? 'new' : editor.id}
        selected={contactOverride ?? (editor === 'new' ? undefined : editor.contactId)} onChange={setContact} />
      {linksReady ? <>
        <LinkedDocuments links={links} onChange={setLinks} />
        <button type="button" onClick={() => setCreateDocument(true)}>새 참고문서 등록 후 연결</button>
      </> : <p role="status">{existingLinks.error ? '참고문서 연결을 불러오지 못했습니다.' : '참고문서 연결을 불러오는 중입니다.'}</p>}
      <div className="faq-admin-actions">
        <button className="admin-primary" type="submit" disabled={saving || !linksReady || createDocument}>저장</button>
        <button type="button" disabled={saving} onClick={() => setEditor(undefined)}>취소</button>
      </div>
    </form>}
    {deleting && <div className="faq-admin-card">
      <p><strong>{deleting.question}</strong> 항목을 삭제하시겠어요?</p>
      <div className="faq-admin-actions">
        <button type="button" disabled={removing} onClick={deleteSelected}>삭제 확인</button>
        <button type="button" disabled={removing} onClick={() => setDeleting(undefined)}>취소</button>
      </div>
    </div>}
    {list.error ? <p role="alert">FAQ를 불러오지 못했습니다.</p> : list.isLoading ? <p>FAQ를 불러오는 중입니다.</p> : <>
      {!list.data?.items.length && <p>표시할 FAQ가 없습니다.</p>}
      {!!list.data?.items.length && <div className="faq-admin-scroll"><table>
        <thead><tr><th scope="col">문의 유형</th><th scope="col">예시 질문</th><th scope="col">답변</th><th scope="col">처리 부서</th><th scope="col">참고문서</th><th scope="col">업무용 전화·내선</th><th scope="col">비고</th><th scope="col">상태</th><th scope="col">관리</th></tr></thead>
        <tbody>{list.data.items.map(item => <tr key={item.id}>
          <td>{item.category}</td><td>{item.question}</td><td>{item.answer.length > 100 ? `${item.answer.slice(0, 100)}…` : item.answer}</td>
          <td>{item.department || '—'}</td><td>{item.reference}</td><td>{item.phone}</td><td>{item.remarks}</td><td>{statuses[item.status]}</td>
          <td><div className="faq-admin-actions"><button type="button" onClick={() => edit(item)}>수정</button>
            <button type="button" onClick={() => setDeleting(item)}>삭제</button></div></td>
        </tr>)}</tbody>
      </table></div>}
      <nav className="faq-admin-actions" aria-label="FAQ 목록 페이지">
        <button type="button" disabled={page === 0} onClick={() => setPage(page - 1)}>이전</button>
        <span>{page + 1} 페이지</span>
        <button type="button" disabled={!list.data?.hasMore} onClick={() => setPage(page + 1)}>다음</button>
      </nav>
    </>}
  </section>;
}
