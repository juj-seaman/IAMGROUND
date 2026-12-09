export type Chunk = { text: string; section: string };
export type Evidence = { content: string; source: string; section: string; page: string };

// Phase 5 can inject a local generator independently of the embedding provider.
export interface AnswerProvider {
  generate(question: string, evidence: readonly Evidence[]): Promise<string>;
}

function normalized(text: string) {
  return text.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

function tokens(text: string) {
  const result = new Set<string>();
  for (const word of normalized(text).split(' ').filter(Boolean)) {
    result.add(word);
    if (/[가-힣]/u.test(word)) {
      for (let i = 0; i < word.length - 1; i++) result.add(word.slice(i, i + 2));
    }
  }
  return result;
}

export function lexicalMatch(question: string, content: string, title: string) {
  const query = tokens(question);
  if (!query.size) return { value: 0, exact: false };
  const terms = tokens(content);
  const titleTerms = tokens(title);
  let hits = 0;
  for (const term of query) {
    if (titleTerms.has(term)) hits += 1.5;
    else if (terms.has(term)) hits++;
  }
  const phrase = normalized(question);
  const exact = phrase.length > 1 && normalized(title + ' ' + content).includes(phrase);
  return { value: hits / (query.size * 1.5), exact };
}

export function cosine(a: number[], b: number[]) {
  if (!a.length || a.length !== b.length) return null;
  let dot = 0, left = 0, right = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    left += a[i] ** 2;
    right += b[i] ** 2;
  }
  const result = dot / Math.sqrt(left * right);
  return Number.isFinite(result) ? Math.max(-1, Math.min(1, result)) : null;
}

export function chunkDocument(body: string): Chunk[] {
  const result: Chunk[] = [];
  let section = '', content = '';
  const flush = () => {
    if (content.trim()) result.push({ section, text: content.trim() });
    content = '';
  };
  for (const line of body.split(/\r?\n/)) {
    const text = line.trim();
    if (!text) continue;
    // Avoid pulling headings into a chunk from an adjacent article.
    if (/^(?:#{1,6}\s+|제\s*\d+\s*(?:조|장|절|항)(?:의\d+)?(?:\s|\(|$))/u.test(text)) {
      flush();
      section = text.replace(/^#+\s+/, '').slice(0, 160);
    }
    if (content.length + text.length > 1000) flush();
    for (let offset = 0; offset < text.length; offset += 920) {
      const chunk = text.slice(offset, offset + 1000);
      if (offset + 1000 < text.length) {
        result.push({ section, text: chunk });
      } else {
        content += (content ? '\n' : '') + chunk;
        break;
      }
    }
  }
  flush();
  return result;
}
