import { unzipSync, strFromU8 } from 'fflate';
import { SaxesParser } from 'saxes';
import { emptyContact, validateContact, type ContactValues } from '../../gencow/contactFields';
import { validateFaq } from '../../gencow/faqFields';

export const faqSheet = '담당업무·연락처';
export const contactSheet = '연수원 홈페이지 담당업무';
export const faqColumns = {
  category: '문의 유형', question: '예시 질문', answer: '답변', department: '처리 부서',
  reference: '참고문서', phone: '업무용 전화·내선', remarks: '비고',
};
export const contactColumns = { department: '부서', assignee: '성명(공개 표기)', task: '홈페이지 주요업무', phone: '연락처' };

type Xml = { name: string; attrs: Record<string, string>; text: string; children: Xml[] };
function parseXml(bytes?: Uint8Array) {
  if (!bytes) throw new Error('워크시트에 필요한 파일을 찾지 못했습니다.');
  const root: Xml = { name: '', attrs: {}, text: '', children: [] };
  const stack = [root];
  const reader = new SaxesParser();
  reader.on('doctype', () => { throw new Error('지원하지 않는 엑셀 XML입니다.'); });
  reader.on('opentag', tag => {
    const node = { name: tag.name.split(':').at(-1)!, attrs: tag.attributes, text: '', children: [] };
    stack.at(-1)!.children.push(node);
    stack.push(node);
  });
  reader.on('text', value => { stack.at(-1)!.text += value; });
  reader.on('cdata', value => { stack.at(-1)!.text += value; });
  reader.on('closetag', () => { stack.pop(); });
  reader.write(strFromU8(bytes)).close();
  return root.children[0];
}

function cellText(node: Xml): string {
  if (node.name === 't') return node.text;
  return node.children.filter(child => child.name === 't' || child.name === 'r').map(cellText).join('');
}

export type WorkbookRow<T> = { row: number; values: T; errors: string[] };

export async function readKnowledgeWorkbook(file: File) {
  if (!/\.xlsx$/i.test(file.name) || !file.size || file.size > 5 * 1024 * 1024) {
    throw new Error('5MB 이하의 XLSX 파일을 선택해 주세요.');
  }
  let total = 0;
  const files = unzipSync(new Uint8Array(await file.arrayBuffer()), { filter: entry => {
    if (!/^xl\/(?:workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|worksheets\/[^/]+\.xml)$/.test(entry.name)) return false;
    total += entry.originalSize;
    if (total > 16 * 1024 * 1024) throw new Error('엑셀의 압축 해제 크기가 제한을 초과했습니다.');
    return true;
  } });
  const tabs = parseXml(files['xl/workbook.xml']).children.find(node => node.name === 'sheets')?.children ?? [];
  const relations = parseXml(files['xl/_rels/workbook.xml.rels']).children;
  const shared = files['xl/sharedStrings.xml'] ? parseXml(files['xl/sharedStrings.xml']).children.map(cellText) : [];
  function load<K extends string>(name: string, columns: Record<K, string>) {
    const tab = tabs.find(item => item.attrs.name === name);
    const target = relations.find(item => item.attrs.Id === tab?.attrs['r:id'] && item.attrs.TargetMode !== 'External')?.attrs.Target;
    if (!target) throw new Error(`'${name}' 시트를 찾지 못했습니다.`);
    const rows = parseXml(files[target.startsWith('/') ? target.slice(1) : `xl/${target}`])
      .children.find(item => item.name === 'sheetData')?.children ?? [];
    const fields = Object.entries<string>(columns) as [K, string][];
    const data = rows.map(row => ({
      row: Number(row.attrs.r),
      cells: new Map(row.children.filter(cell => cell.name === 'c').map(cell => {
        const raw = cell.children.find(child => child.name === 'v')?.text ?? '';
        const value = cell.attrs.t === 's' ? shared[Number(raw)] ?? '' : cell.attrs.t === 'inlineStr'
          ? cellText(cell.children.find(child => child.name === 'is') ?? cell) : raw;
        return [cell.attrs.r.replace(/\d+$/, ''), { value: value.trim(), invalid: cell.attrs.t === 'e' || cell.children.some(child => child.name === 'f') }];
      })),
    }));
    const header = data.findIndex(({ cells }) => fields.every(([, label]) =>
      [...cells.values()].filter(cell => !cell.invalid && cell.value === label).length === 1));
    if (header < 0) throw new Error(`'${name}' 시트의 열 이름을 확인해 주세요.`);
    const mapped = fields.map(([key, label]) => [key, [...data[header].cells].find(([, cell]) => cell.value === label)![0]] as const);
    const result = data.slice(header + 1).flatMap(({ row, cells }) => {
      const values = Object.fromEntries(mapped.map(([key, col]) => [key, cells.get(col)?.value ?? ''])) as Record<K, string>;
      const invalid = mapped.some(([, col]) => cells.get(col)?.invalid);
      return invalid || Object.values(values).some(Boolean) ? [{ row, values, errors: invalid ? ['수식 또는 오류 셀을 값으로 바꿔 주세요.'] : [] }] : [];
    });
    if (result.length > 200) throw new Error(`'${name}' 시트는 한 번에 200행까지 올릴 수 있습니다.`);
    return result;
  }

  return {
    faq: load(faqSheet, faqColumns).map(row => ({ ...row, errors: [...row.errors, ...validateFaq(row.values)] })),
    contacts: load(contactSheet, contactColumns).map(row => {
      const values: ContactValues = { ...emptyContact, ...row.values };
      return { ...row, values, errors: [...row.errors, ...validateContact(values)] };
    }),
  };
}

export function compareWorkbook<T, U extends T>(
  rows: WorkbookRow<T>[], existing: U[], key: (values: T) => string,
  columns: readonly (keyof T)[],
) {
  const counts = new Map<string, number>();
  for (const row of rows) counts.set(key(row.values), (counts.get(key(row.values)) ?? 0) + 1);
  const records = new Map(existing.map(item => [key(item), item]));
  return rows.map(row => {
    const match = records.get(key(row.values));
    const changed = match ? columns.filter(column => row.values[column] !== match[column]) : [];
    const errors = [...row.errors];
    if ((counts.get(key(row.values)) ?? 0) > 1) errors.push('엑셀 안에 같은 식별 항목이 여러 행에 있습니다.');
    return { ...row, match, changed, errors, state: errors.length ? '충돌' : !match ? '신규' : changed.length ? '수정' : '변경 없음' };
  });
}
