import { useState } from 'react';
import { contactKey, type ContactValues } from '../gencow/contactFields';
import { normalizeQuestion, type FaqValues } from '../gencow/faqFields';
import AdminContacts from './AdminContacts';
import AdminFaq from './AdminFaq';
import { api } from './gencow/api';
import { apiClient } from './lib/apiClient';
import {
  compareWorkbook, contactColumns, contactSheet, faqColumns, faqSheet, readKnowledgeWorkbook,
} from './lib/knowledgeWorkbook';
import type { AdminFaqListOutputResult, ContactsListOutputResult } from './gencow/operations.d.ts';

type Faq = AdminFaqListOutputResult['items'][number];
type Contact = ContactsListOutputResult['items'][number];
type PreviewRow<T, U extends T> = ReturnType<typeof compareWorkbook<T, U>>[number];
type Preview = { faq: PreviewRow<FaqValues, Faq>[]; contacts: PreviewRow<ContactValues, Contact>[] };
type Sheet = keyof Preview;
const faqKeys = Object.keys(faqColumns) as (keyof FaqValues)[];
const contactKeys = Object.keys(contactColumns) as (keyof typeof contactColumns)[];
const titles = { faq: faqSheet, contacts: contactSheet };
const referenceKey = (values: FaqValues) => normalizeQuestion(values.question);

function PreviewTable<T, U extends T>({ rows, labels, selected, onToggle, busy }: {
  rows: PreviewRow<T, U>[]; labels: Partial<Record<keyof T, string>>; selected: ReadonlySet<number>;
  onToggle: (row: number) => void; busy: boolean;
}) {
  const columns = Object.keys(labels) as (keyof T)[];
  return <div className="faq-admin-scroll"><table>
    <thead><tr><th>선택</th><th>엑셀 행</th>
      {columns.map(key => <th key={String(key)}>{labels[key]}</th>)}<th>처리</th></tr></thead>
    <tbody>{rows.map(row => <tr key={row.row}>
      <td><input type="checkbox" aria-label={`${row.row}행 저장 선택`} checked={selected.has(row.row)}
        disabled={busy || !['신규', '수정'].includes(row.state)} onChange={() => onToggle(row.row)} /></td>
      <td>{row.row}</td>
      {columns.map(key => <td key={String(key)}>{row.changed.includes(key) && row.match
        ? <><del>{String(row.match[key] || '—')}</del><br />{String(row.values[key] || '—')}</>
        : String(row.values[key] ?? '')}</td>)}
      <td>{row.state}{row.errors.length ? ` · ${row.errors.join(' ')}` : ''}</td>
    </tr>)}</tbody>
  </table></div>;
}

async function previewWorkbook(file: File): Promise<Preview> {
  const parsed = await readKnowledgeWorkbook(file);
  const faq = await apiClient.call.query(api.adminFaq.export, {});
  const contacts: Contact[] = [];
  for (let page = 0; ; page++) {
    const response = await apiClient.call.query(api.contacts.list, { search: '', page });
    contacts.push(...response.items);
    if (!response.hasMore) break;
  }
  return {
    faq: compareWorkbook(parsed.faq, faq.items, referenceKey, faqKeys),
    contacts: compareWorkbook(parsed.contacts, contacts, contactKey, contactKeys),
  };
}

export default function AdminKnowledge() {
  const [active, setActive] = useState<Sheet>('faq');
  const [preview, setPreview] = useState<Preview>();
  const [file, setFile] = useState<File>();
  const [selection, setSelection] = useState<Record<Sheet, Set<number>>>({ faq: new Set(), contacts: new Set() });
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [version, setVersion] = useState(0);

  async function load(source: File) {
    setFile(source);
    setPreview(undefined);
    setSelection({ faq: new Set(), contacts: new Set() });
    setMessage('');
    setBusy(true);
    try { setPreview(await previewWorkbook(source)); }
    catch (error) { setMessage(error instanceof Error ? error.message : '엑셀을 확인하지 못했습니다.'); }
    finally { setBusy(false); }
  }

  function toggle(sheet: Sheet, row: number) {
    setSelection(current => {
      const next = new Set(current[sheet]);
      if (next.has(row)) next.delete(row);
      else next.add(row);
      return { ...current, [sheet]: next };
    });
  }

  async function saveSelected() {
    if (!preview || !file || busy) return;
    setBusy(true);
    const faq = preview.faq.filter(row => selection.faq.has(row.row));
    const contacts = preview.contacts.filter(row => selection.contacts.has(row.row));
    const outcomes: string[] = [];
    if (faq.length) {
      try {
        const result = await apiClient.call.mutate(api.adminFaq.save, { changes: faq.map(({ values, match }) => ({
          values, id: match?.id, revision: match?.revision,
        })) });
        outcomes.push(`FAQ ${result.ok ? `${result.ids.length}건 저장` : '저장 실패'}`);
      } catch { outcomes.push('FAQ 저장 응답을 확인하지 못함'); }
    }
    if (contacts.length) {
      try {
        const result = await apiClient.call.mutate(api.contacts.save, { changes: contacts.map(({ values, match }) => ({
          values: match ? { ...values, category: match.category, system: match.system, visibility: match.visibility,
            showAssignee: match.showAssignee, state: match.state, remarks: match.remarks } : values,
          id: match?.id, revision: match?.revision,
        })) });
        outcomes.push(`연락처 ${result.ok ? `${result.ids.length}건 저장` : '저장 실패'}`);
      } catch { outcomes.push('연락처 저장 응답을 확인하지 못함'); }
    }
    setVersion(current => current + 1);
    await load(file);
    setMessage(outcomes.join(' · ') + '. 최신 데이터와 다시 비교해 주세요.');
  }

  return <div>
    <section className="faq-admin" aria-labelledby="knowledge-title">
      <h2 id="knowledge-title">FAQ 및 담당업무·연락처 관리</h2>
      <nav aria-label="엑셀 시트" className="faq-admin-actions">
        {(Object.keys(titles) as Sheet[]).map(sheet => <button type="button" key={sheet}
          aria-pressed={active === sheet} className={active === sheet ? 'admin-primary' : undefined}
          onClick={() => setActive(sheet)}>{titles[sheet]}</button>)}
      </nav>
      <section className="faq-admin-card" aria-label="통합 엑셀 업로드">
        <label>통합 엑셀 업로드 <input type="file" accept=".xlsx" disabled={busy} onChange={event => {
          const chosen = event.target.files?.[0];
          if (chosen) void load(chosen);
          event.target.value = '';
        }} /></label>
        {busy && <p role="status">엑셀을 처리하고 있습니다.</p>}
        {message && <p role="status">{message}</p>}
        {preview && <>
          <p>신규·수정 중 저장할 행을 선택하세요. 충돌 행은 원본을 정정한 후 다시 올려 주세요.</p>
          {(Object.keys(titles) as Sheet[]).map(sheet => <p key={sheet}>{titles[sheet]} · {
            ['신규', '수정', '변경 없음', '충돌'].map(state =>
              `${state} ${preview[sheet].filter(row => row.state === state).length}건`).join(' · ')
          }</p>)}
          {active === 'faq'
            ? <PreviewTable rows={preview.faq} labels={faqColumns} busy={busy} selected={selection.faq} onToggle={row => toggle('faq', row)} />
            : <PreviewTable rows={preview.contacts} labels={contactColumns} busy={busy} selected={selection.contacts} onToggle={row => toggle('contacts', row)} />}
          <button type="button" className="admin-primary" disabled={busy || !(selection.faq.size + selection.contacts.size)}
            onClick={() => void saveSelected()}>선택한 {selection.faq.size + selection.contacts.size}건 저장</button>
        </>}
      </section>
    </section>
    {active === 'faq' ? <AdminFaq key={version} /> : <AdminContacts key={version} />}
  </div>;
}
