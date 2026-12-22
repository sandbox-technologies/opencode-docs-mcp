import MiniSearch from 'minisearch';
import { pageUrl, type DocPage } from './docs.js';

export interface Section {
  title: string;
  anchor: string;
  level: number;
  /** Text from this heading up to the next heading of any level */
  body: string;
  /** Text from this heading up to the next heading of the same or a higher level */
  full: string;
}

export interface SearchHit {
  page: DocPage;
  section: Section;
  url: string;
  snippet: string;
}

const slug = (text: string): string =>
  text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .trim()
    .replace(/\s/g, '-');

export function splitSections(markdown: string): Section[] {
  const lines = markdown.split('\n');
  const heads: { line: number; level: number; title: string; anchor: string }[] = [];
  const seen = new Map<string, number>();
  let fence = '';
  lines.forEach((text, line) => {
    const mark = text.match(/^\s*(`{3,}|~{3,})/)?.[1];
    if (mark) {
      if (!fence) fence = mark;
      else if (mark[0] === fence[0] && mark.length >= fence.length) fence = '';
      return;
    }
    if (fence) return;
    const heading = text.match(/^(#{1,6})\s+(.+?)\s*$/);
    if (!heading) return;
    const title = heading[2].replace(/`/g, '').replace(/\[(.+?)\]\(.*?\)/g, '$1');
    const base = slug(title);
    const count = seen.get(base) ?? 0;
    seen.set(base, count + 1);
    heads.push({ line, level: heading[1].length, title, anchor: count ? `${base}-${count}` : base });
  });
  return heads.map((head, i) => {
    const end = heads[i + 1]?.line ?? lines.length;
    const fullEnd = heads.slice(i + 1).find((other) => other.level <= head.level)?.line ?? lines.length;
    return {
      title: head.title,
      anchor: head.anchor,
      level: head.level,
      body: lines.slice(head.line + 1, end).join('\n').trim(),
      full: lines.slice(head.line, fullEnd).join('\n').trim(),
    };
  });
}

const STOP_WORDS = new Set(
  'a an and are as at be by can do does for from how i in is it my of on or that the this to use using what when where which with you your opencode'.split(' '),
);

/** Lowercases, drops filler words, and removes a plural "s" so that "agents" matches "agent". */
function term(word: string): string | null {
  const lower = word.toLowerCase();
  if (STOP_WORDS.has(lower)) return null;
  return lower.length > 3 && /[^s]s$/.test(lower) ? lower.slice(0, -1) : lower;
}

const SNIPPET = 500;

function snippet(body: string, terms: string[]): string {
  if (body.length <= SNIPPET) return body;
  const lower = body.toLowerCase();
  const found = terms.map((term) => lower.indexOf(term)).filter((i) => i >= 0);
  const match = found.length ? Math.min(...found) : 0;
  // Start on a line boundary so that code and lists stay readable.
  const start = match < SNIPPET / 2 ? 0 : body.lastIndexOf('\n', match) + 1;
  const from = match - start > SNIPPET / 2 ? match - SNIPPET / 2 : start;
  const end = Math.min(body.length, from + SNIPPET);
  return `${from > 0 ? '...' : ''}${body.slice(from, end).trim()}${end < body.length ? '...' : ''}`;
}

export class DocsSearch {
  private sections = new Map<string, { page: DocPage; section: Section }>();
  private index = new MiniSearch({
    fields: ['title', 'page', 'body'],
    processTerm: term,
    searchOptions: {
      boost: { title: 3, page: 4 },
      prefix: (word) => word.length > 3,
      fuzzy: (word) => (word.length > 5 ? 0.2 : false),
    },
  });

  constructor(pages: Iterable<DocPage>) {
    for (const page of pages) {
      const words = `${page.title} ${page.category} ${page.path.split('/').slice(2).join(' ')}`;
      splitSections(page.content).forEach((section, i) => {
        const id = `${page.path}#${i}`;
        this.sections.set(id, { page, section });
        this.index.add({ id, title: section.title, page: words, body: section.body });
      });
    }
  }

  search(query: string, limit: number): SearchHit[] {
    const hits: SearchHit[] = [];
    const perPage = new Map<string, number>();
    for (const result of this.index.search(query)) {
      const { page, section } = this.sections.get(result.id)!;
      const count = perPage.get(page.path) ?? 0;
      // Two sections per page, so one long page cannot fill the results.
      if (count === 2 || !section.body) continue;
      perPage.set(page.path, count + 1);
      const url = section.level === 1 ? pageUrl(page.path) : `${pageUrl(page.path)}#${section.anchor}`;
      hits.push({ page, section, url, snippet: snippet(section.body, result.terms) });
      if (hits.length === limit) break;
    }
    return hits;
  }
}
