import { unzipSync } from 'fflate';
import { SaxesParser } from 'saxes';
import { extractText, getDocumentProxy } from 'unpdf';

export const maxDocumentSize = 10 * 1024 * 1024;
const maxBody = 500_000;
const maxArchiveXml = 12 * 1024 * 1024;
const utf8 = new TextDecoder('utf-8', { fatal: true });

export class DocumentInputError extends Error {}

export function readDocumentFile(bytes: Uint8Array, name: string) {
  const extension = name.toLowerCase().split('.').at(-1);
  if (!bytes.length || bytes.length > maxDocumentSize) throw new DocumentInputError('파일은 1바이트 이상 10MB 이하여야 합니다.');
  if (extension === 'hwp') throw new DocumentInputError('HWP는 PDF 또는 HWPX로 변환하거나 본문을 직접 입력해 주세요.');
  if (extension === 'txt' || extension === 'md') {
    try {
      const text = utf8.decode(bytes);
      if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(text)) throw new Error();
      return { extension, text };
    } catch { throw new DocumentInputError('UTF-8 형식의 텍스트 파일이 필요합니다.'); }
  }
  if (extension === 'pdf' && new TextDecoder().decode(bytes.subarray(0, 5)) === '%PDF-') return { extension };
  if (extension === 'docx' || extension === 'hwpx') {
    if (bytes[0] !== 0x50 || bytes[1] !== 0x4b || bytes[2] !== 3 || bytes[3] !== 4) {
      throw new DocumentInputError('압축 문서 형식이 올바르지 않습니다.');
    }
    let total = 0;
    let matched = 0;
    try {
      const files = unzipSync(bytes, { filter: entry => {
        const relevant = extension === 'docx'
          ? entry.name === '[Content_Types].xml' || entry.name === 'word/document.xml'
          : entry.name === 'mimetype' || /^Contents\/section\d+\.xml$/.test(entry.name);
        if (relevant && (++matched > 200 || (total += entry.originalSize) > maxArchiveXml)) throw new Error();
        return relevant;
      } });
      const names = Object.keys(files);
      const sections = names.filter(path => /^Contents\/section\d+\.xml$/.test(path))
        .sort((a, b) => Number(a.match(/\d+/)?.[0]) - Number(b.match(/\d+/)?.[0]));
      if (extension === 'docx' && files['word/document.xml'] && files['[Content_Types].xml'] &&
          utf8.decode(files['[Content_Types].xml']).includes('wordprocessingml.document.main+xml')) {
        return { extension, xml: [files['word/document.xml']] };
      }
      if (extension === 'hwpx' && sections.length && files.mimetype &&
          utf8.decode(files.mimetype).trim() === 'application/hwp+zip') {
        return { extension, xml: sections.map(path => files[path]) };
      }
    } catch { /* report a bounded, generic validation error below */ }
    throw new DocumentInputError('지원하는 DOCX/HWPX 구조가 아니거나 문서 XML 용량 한도를 초과했습니다.');
  }
  throw new DocumentInputError('PDF, HWPX, DOCX, TXT, Markdown 파일의 실제 형식을 확인해 주세요.');
}

function xmlText(bytes: Uint8Array) {
  const parts: string[] = [];
  const parser = new SaxesParser({ xmlns: true });
  const stack: string[] = [];
  parser.on('doctype', () => { throw new Error('DTD is not permitted'); });
  parser.on('opentag', tag => { stack.push(tag.local); });
  parser.on('text', text => { if (stack.at(-1) === 't') parts.push(text); });
  parser.on('closetag', tag => {
    stack.pop();
    if (tag.local === 'p') parts.push('\n');
    if (tag.local === 'tab') parts.push('\t');
    if (tag.local === 'br' || tag.local === 'lineBreak') parts.push('\n');
  });
  parser.write(utf8.decode(bytes)).close();
  return parts.join('');
}

export async function parseDocument(bytes: Uint8Array, input: ReturnType<typeof readDocumentFile>) {
  try {
    let text: string;
    if (input.text !== undefined) text = input.text;
    else if (input.xml) text = input.xml.map(xmlText).join('\n');
    else {
      const pdf = await getDocumentProxy(bytes.slice(), { useSystemFonts: false, maxImageSize: 16_777_216, verbosity: 0 });
      try {
        if (pdf.numPages > 300) return { body: '', parsingStatus: 'failed' as const, parsingError: 'PDF는 300쪽까지 처리할 수 있습니다.' };
        text = '';
        for (let first = 1; first <= pdf.numPages; first += 8) {
          const pages = Array.from({ length: Math.min(8, pdf.numPages - first + 1) }, (_, offset) => first + offset);
          const result = await extractText(pdf, { mergePages: false, pages });
          text += (Array.isArray(result.text) ? result.text.join('\n\n') : result.text) + '\n\n';
          if (text.length > maxBody) break;
        }
      } finally { await pdf.loadingTask.destroy(); }
    }
    const body = text.trim();
    if (!body) return { body: '', parsingStatus: 'failed' as const, parsingError: '텍스트가 없습니다. 스캔 PDF라면 OCR 변환본을 사용해 주세요.' };
    if (body.length > maxBody) return { body: '', parsingStatus: 'failed' as const, parsingError: '추출 본문이 50만 자를 초과합니다.' };
    return { body, parsingStatus: 'ready' as const, parsingError: '' };
  } catch {
    return { body: '', parsingStatus: 'failed' as const, parsingError: '본문 추출에 실패했습니다. 문서 손상 또는 암호 설정을 확인해 주세요.' };
  }
}
