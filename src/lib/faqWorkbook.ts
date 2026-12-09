import { faqFields, type FaqValues } from '../../gencow/faqFields';

const maxSize = 2 * 1024 * 1024;
const maxRows = 200;
const maxColumns = 40;

export function mapWorkbookColumns(header: { text: string }[], fields: readonly { label: string }[]) {
  const removeSpaces = (value: string) => value.replace(/\s+/g, '');
  return fields.map(field => header.findIndex(cell => removeSpaces(cell.text) === removeSpaces(field.label)));
}

export const mapFaqColumns = (header: { text: string }[]) => mapWorkbookColumns(header, faqFields);

export async function readWorkbook(file: File, fields: readonly { label: string }[]) {
  if (!file.name.toLowerCase().endsWith('.xlsx') || !file.size || file.size > maxSize) {
    throw new Error('2MB 이하의 XLSX 파일을 선택해 주세요.');
  }
  const data = await file.arrayBuffer();
  if (new DataView(data).byteLength < 4 || new DataView(data).getUint32(0) !== 0x504b0304) {
    throw new Error('유효한 XLSX 파일을 선택해 주세요.');
  }
  const { Workbook } = await import('exceljs');
  const workbook = new Workbook();
  try {
    await workbook.xlsx.load(data);
  } catch {
    throw new Error('엑셀 파일을 읽을 수 없습니다.');
  }
  const sheet = workbook.worksheets[0];
  if (!sheet || sheet.rowCount < 1 || sheet.rowCount > maxRows + 15 || sheet.columnCount > maxColumns) {
    throw new Error('첫 시트에 헤더를 포함해 최대 200건을 입력해 주세요.');
  }
  const rows = Array.from({ length: sheet.rowCount }, (_, rowIndex) => {
    const row = sheet.getRow(rowIndex + 1);
    return Array.from({ length: sheet.columnCount }, (_, index) => {
      const cell = row.getCell(index + 1);
      const invalid = Boolean(cell.formula) || (typeof cell.value === 'object' && cell.value !== null && 'error' in cell.value);
      return { text: invalid ? '' : cell.text.trim(), invalid };
    });
  });
  const matches = rows.slice(0, 15).map(row => mapWorkbookColumns(row, fields));
  const count = (columns: number[]) => columns.filter(index => index >= 0).length;
  const firstEligibleHeader = Math.max(0, rows.length - maxRows - 1);
  const header = matches.reduce((best, match, index) =>
    index >= firstEligibleHeader && count(match) > count(matches[best]) ? index : best, firstEligibleHeader);
  return { rows, header, columns: matches[header] };
}

export const readFaqWorkbook = (file: File) => readWorkbook(file, faqFields);

export async function encodeWorkbook<Key extends string>(
  items: Record<Key, string>[], fields: readonly { key: Key; label: string }[], sheetName: string,
  errors?: { row: number; reason: string }[],
) {
  const { Workbook } = await import('exceljs');
  const workbook = new Workbook();
  const sheet = workbook.addWorksheet(sheetName);
  sheet.columns = fields.map(({ key, label }) => ({
    key, header: label, width: key === 'question' || key === 'answer' ? 55 : 24,
  }));
  sheet.getRow(1).font = { bold: true };
  for (const item of items) sheet.addRow(fields.map(({ key }) => item[key]));
  if (errors) {
    const notes = workbook.addWorksheet('오류 내역');
    notes.addRow(['원본 행', '오류 사유']);
    for (const error of errors) notes.addRow([error.row, error.reason]);
  }
  return workbook.xlsx.writeBuffer();
}

export const encodeFaqWorkbook = (items: FaqValues[], errors?: { row: number; reason: string }[]) =>
  encodeWorkbook(items, faqFields, 'FAQ', errors);

export function downloadWorkbook(bytes: Awaited<ReturnType<typeof encodeFaqWorkbook>>, name: string) {
  const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function downloadFaqWorkbook(items: FaqValues[], name: string, errors?: { row: number; reason: string }[]) {
  downloadWorkbook(await encodeFaqWorkbook(items, errors), name);
}
