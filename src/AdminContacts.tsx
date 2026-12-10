import { useState, type FormEvent } from 'react';
import { useMutation, useQuery } from '@gencow/react';
import { contactFields, contactKey, emptyContact, validateContact } from '../gencow/contactFields';
import { api } from './gencow/api';
import type { ContactsListOutputResult } from './gencow/operations.d.ts';
import { apiClient } from './lib/apiClient';
import { downloadWorkbook, encodeWorkbook, mapWorkbookColumns, readWorkbook } from './lib/faqWorkbook';

type Contact = ContactsListOutputResult['items'][number];
type Workbook = Awaited<ReturnType<typeof readWorkbook>>;

export function ContactPicker({ selected, onChange }: { selected?: string; onChange: (id: string) => void }) {
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);
  const list = useQuery(api.contacts.list, { search, page });
  return <fieldset className="documents-fieldset">
    <legend>연결 담당업무 및 연락처</legend>
    <label>담당업무 검색 <input type="search" value={search} onChange={event => {
      setSearch(event.target.value); setPage(0);
    }} /></label>
    <label>담당업무 선택 <select value={selected ?? ''} onChange={event => onChange(event.target.value)}>
      <option value="">연결 없음</option>
      {selected && !list.data?.items.some(item => item.id === selected) && <option value={selected}>기존 연결</option>}
      {list.data?.items.map(item => <option key={item.id} value={item.id}>{item.department} · {item.task}</option>)}
    </select></label>
    {list.error && <p role="alert">담당업무를 불러오지 못했습니다.</p>}
    <div className="faq-admin-actions">
      <button type="button" disabled={!page} onClick={() => setPage(page - 1)}>이전 업무</button>
      <button type="button" disabled={!list.data?.hasMore} onClick={() => setPage(page + 1)}>다음 업무</button>
    </div>
  </fieldset>;
}

export default function AdminContacts() {
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);
  const [editor, setEditor] = useState<Contact | 'new'>();
  const [values, setValues] = useState(emptyContact);
  const [removing, setRemoving] = useState<Contact>();
  const [workbook, setWorkbook] = useState<Workbook>();
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const list = useQuery(api.contacts.list, { search, page });
  const save = useMutation(api.contacts.save);
  const archive = useMutation(api.contacts.archive);

  async function perform(operation: () => Promise<void>) {
    setBusy(true);
    setError('');
    setNotice('');
    try { await operation(); }
    catch { setError('작업을 완료하지 못했습니다. 다시 시도해 주세요.'); }
    finally { setBusy(false); }
  }

  function edit(item: Contact | 'new') {
    const fields = { ...emptyContact };
    if (item !== 'new') for (const { key } of contactFields) fields[key] = item[key];
    setValues(fields);
    setEditor(item);
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editor || busy) return;
    const errors = validateContact(values);
    if (errors.length) { setError(errors.join(' ')); return; }
    void perform(async () => {
      const result = await save.mutate({ changes: [{ values, id: editor === 'new' ? undefined : editor.id,
        revision: editor === 'new' ? undefined : editor.revision }] });
      if (!result.ok) { setError(result.message); return; }
      setEditor(undefined);
      setNotice(result.message);
      await list.refetch();
    });
  }

  async function download(template: boolean) {
    await perform(async () => {
      const all: Contact[] = [];
      if (!template) for (let index = 0; ; index++) {
        const result = await apiClient.call.query(api.contacts.list, { search: '', page: index });
        all.push(...result.items);
        if (!result.hasMore) break;
      }
      downloadWorkbook(await encodeWorkbook(all, contactFields, '담당업무'), template ? '담당업무-양식.xlsx' : '담당업무-연락처.xlsx');
    });
  }

  const seen = new Set<string>();
  const columns = workbook?.columns.filter(index => index >= 0) ?? [];
  const validMapping = Boolean(workbook && new Set(columns).size === columns.length &&
    contactFields.every((field, index) => !('required' in field) || workbook.columns[index] >= 0));
  const rows = workbook && validMapping ? workbook.rows.slice(workbook.header + 1).flatMap((cells, index) => {
    if (!cells.some(cell => cell.text || cell.invalid)) return [];
    const values = { ...emptyContact };
    contactFields.forEach(({ key }, column) => {
      const value = cells[workbook.columns[column]]?.text;
      values[key] = value || emptyContact[key];
    });
    const errors = validateContact(values);
    if (workbook.columns.some(column => cells[column]?.invalid)) errors.push('수식 또는 오류 셀이 포함되어 있습니다.');
    const key = contactKey(values);
    if (seen.has(key)) errors.push('파일 안에 같은 부서·업무가 있습니다.');
    seen.add(key);
    return [{ row: index + workbook.header + 2, values, errors }];
  }) : [];

  return <section className="faq-admin" aria-labelledby="contacts-title">
    <h2 id="contacts-title">담당업무 및 연락처</h2>
    <div className="faq-admin-toolbar">
      <label>업무·부서 검색 <input type="search" value={search} onChange={event => {
        setSearch(event.target.value); setPage(0);
      }} /></label>
      <button type="button" disabled={busy} onClick={() => void download(true)}>엑셀 양식</button>
      <button type="button" disabled={busy} onClick={() => void download(false)}>엑셀 다운로드</button>
      <button className="admin-primary" type="button" onClick={() => edit('new')}>담당업무 등록</button>
    </div>
    {notice && <p role="status">{notice}</p>}{error && <p role="alert">{error}</p>}
    <details className="faq-admin-card">
      <summary>엑셀 가져오기</summary>
      <p>등록 전 열과 값을 확인하세요. 이미 등록된 부서·업무는 관리 화면에서 직접 수정할 수 있습니다.</p>
      <label>XLSX 파일 <input type="file" accept=".xlsx" disabled={busy} onChange={event => {
        const file = event.target.files?.[0];
        event.target.value = '';
        setWorkbook(undefined);
        if (file) void perform(async () => {
          try { setWorkbook(await readWorkbook(file, contactFields)); }
          catch (error) { setError(error instanceof Error ? error.message : '파일을 읽지 못했습니다.'); }
        });
      }} /></label>
      {workbook && <>
        <label>헤더 행 <select value={workbook.header} onChange={event => {
          const header = Number(event.target.value);
          setWorkbook({ ...workbook, header, columns: mapWorkbookColumns(workbook.rows[header], contactFields) });
        }}>
          {workbook.rows.slice(0, 15).map((_, index) => index >= workbook.rows.length - 201 &&
            <option key={index} value={index}>{index + 1}행</option>)}</select></label>
        <div className="faq-admin-fields">{contactFields.map(({ key, label }, index) => <label key={key}>{label}
          <select value={workbook.columns[index]} onChange={event => setWorkbook({
            ...workbook, columns: workbook.columns.map((column, i) => i === index ? Number(event.target.value) : column),
          })}>
            <option value={-1}>선택 안 함</option>
            {workbook.rows[workbook.header].map((cell, index) => <option key={index} value={index}>{index + 1}열 · {cell.text}</option>)}
          </select></label>)}</div>
        {!validMapping && <p>필수 열을 지정하고 같은 열을 중복 선택하지 마세요.</p>}
        {rows.length > 0 && <div className="faq-admin-scroll"><table>
          <thead><tr><th>행</th>{contactFields.map(({ key, label }) => <th key={key}>{label}</th>)}<th>검증</th></tr></thead>
          <tbody>{rows.map(row => <tr key={row.row}><td>{row.row}</td>
            {contactFields.map(({ key }) => <td key={key}>{row.values[key]}</td>)}<td>{row.errors.join(' ') || '등록 가능'}</td></tr>)}</tbody>
        </table></div>}
        <button type="button" disabled={busy || !rows.length || rows.some(row => row.errors.length)}
          onClick={() => void perform(async () => {
            const result = await save.mutate({ changes: rows.map(row => ({ values: row.values })) });
            if (!result.ok) { setError(result.message); return; }
            setWorkbook(undefined); setNotice(result.message); await list.refetch();
          })}>{rows.length}건 등록</button>
      </>}
    </details>
    {editor && <form className="faq-admin-card" onSubmit={submit}>
      <h3>{editor === 'new' ? '담당업무 등록' : '담당업무 수정'}</h3>
      <div className="faq-admin-fields">{contactFields.map(field => <label key={field.key}>{field.label}
        {'options' in field
          ? <select value={values[field.key]} onChange={event => setValues({ ...values, [field.key]: event.target.value })}>
            {field.options.map(option => <option key={option}>{option}</option>)}</select>
          : <input value={values[field.key]} required={'required' in field} maxLength={field.max}
            onChange={event => setValues({ ...values, [field.key]: event.target.value })} />}
      </label>)}</div>
      <div className="faq-admin-actions">
        <button className="admin-primary" type="submit" disabled={busy}>저장</button>
        <button type="button" onClick={() => setEditor(undefined)}>취소</button>
      </div>
    </form>}
    {removing && <div className="faq-admin-card">
      <p>{removing.task} 항목을 삭제하시겠어요?</p>
      <button type="button" disabled={busy} onClick={() => void perform(async () => {
        const result = await archive.mutate({ id: removing.id, revision: removing.revision });
        if (!result.ok) { setError('이미 변경되었습니다. 목록을 다시 확인해 주세요.'); return; }
        if (editor !== 'new' && editor?.id === removing.id) setEditor(undefined);
        setRemoving(undefined); setNotice('담당업무를 삭제했습니다.'); await list.refetch();
      })}>삭제 확인</button>
      <button type="button" onClick={() => setRemoving(undefined)}>취소</button>
    </div>}
    {list.error && <p role="alert">담당업무 목록을 불러오지 못했습니다.</p>}
    {list.isLoading && <p role="status">담당업무 목록을 불러오는 중입니다.</p>}
    {list.data && <div className="faq-admin-scroll"><table>
      <thead><tr><th>부서</th><th>성명(공개 표기)</th><th>홈페이지 주요업무</th><th>연락처</th><th>공개 범위</th><th>상태</th><th>관리</th></tr></thead>
      <tbody>{list.data.items.map(item => <tr key={item.id}><td>{item.department}</td><td>{item.assignee}</td>
        <td>{item.task}</td><td>{item.phone}</td><td>{item.visibility}</td><td>{item.state}</td><td>
          <button type="button" onClick={() => edit(item)}>수정</button>
          <button type="button" onClick={() => setRemoving(item)}>삭제</button>
        </td></tr>)}</tbody>
    </table>{!list.data.items.length && <p>등록된 담당업무가 없습니다.</p>}</div>}
    <div className="faq-admin-actions">
      <button type="button" disabled={!page} onClick={() => setPage(page - 1)}>이전</button>
      <button type="button" disabled={!list.data?.hasMore} onClick={() => setPage(page + 1)}>다음</button>
    </div>
  </section>;
}
