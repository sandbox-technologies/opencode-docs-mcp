/** Reads the OpenCode docs from the Markdown that opencode.ai publishes. */

const SITE = 'https://opencode.ai';
const LIST_URL = `${SITE}/docs/llms.txt`;
const OPENAPI_URL = `${SITE}/docs/openapi.json`;
/** The only page with no Markdown version. It is generated from the OpenAPI file. */
const API_PAGE = '/docs/build/api';

export interface PageRef {
  /** Path without a trailing slash, e.g. /docs/mcp-servers */
  path: string;
  title: string;
  /** Headings above the page in llms.txt, e.g. "Console > API" */
  category: string;
}

export interface DocPage extends PageRef {
  content: string;
}

export interface Snapshot {
  updatedAt: string;
  pages: DocPage[];
}

export type Fetch = typeof fetch;

export const pageUrl = (path: string): string => `${SITE}${path}/`;

/** Accepts "mcp-servers", "/docs/mcp-servers/", a full URL, or a .md path. */
export function normalizePath(input: string): string {
  let path = input.trim().replace(/^https?:\/\/(www\.)?opencode\.ai(?=\/|$)/, '');
  path = path.replace(/[?#].*$/, '').replace(/\.md$/, '').replace(/^\/+|\/+$/g, '');
  if (path === '' || path === 'docs' || path === 'docs/index') return '/docs';
  return path.startsWith('docs/') ? `/${path}` : `/docs/${path}`;
}

/** Parses llms.txt: ## and ### headings are categories, list links are pages. */
export function parseList(text: string): PageRef[] {
  const pages = new Map<string, PageRef>();
  let section = '';
  let group = '';
  for (const line of text.split('\n')) {
    const heading = line.match(/^(#{2,3})\s+(.+?)\s*$/);
    if (heading) {
      if (heading[1] === '##') {
        section = heading[2];
        group = '';
      } else {
        group = heading[2];
      }
      continue;
    }
    const link = line.match(/^\s*-\s+\[(.+?)\]\((https:\/\/opencode\.ai\/docs(?:\/[^)]*)?)\)/);
    if (!link) continue;
    const path = normalizePath(link[2]);
    if (!pages.has(path)) {
      pages.set(path, { path, title: link[1], category: [section, group].filter(Boolean).join(' > ') });
    }
  }
  return [...pages.values()];
}

async function get(url: string, fetchFn: Fetch, type: string): Promise<string> {
  const response = await fetchFn(url, { signal: AbortSignal.timeout(10_000) });
  if (!response.ok) throw new Error(`${url} returned ${response.status}`);
  // Missing pages redirect to HTML, so a 200 alone does not mean we got the page.
  const actual = response.headers.get('content-type') ?? '';
  if (!actual.includes(type)) throw new Error(`${url} returned ${actual || 'no content type'}, expected ${type}`);
  return response.text();
}

export async function fetchList(fetchFn: Fetch = fetch): Promise<PageRef[]> {
  const pages = parseList(await get(LIST_URL, fetchFn, 'text/plain'));
  if (pages.length === 0) throw new Error(`${LIST_URL} listed no pages`);
  return pages;
}

/** The docs link to each other as /config, which means /docs/config. */
function absoluteLinks(markdown: string, known: ReadonlySet<string>): string {
  return markdown.replace(/\]\(\/(?!\/)([^)#\s]*)(#[^)\s]*)?\)/g, (_, target: string, hash = '') => {
    const path = normalizePath(target);
    return known.has(path) ? `](${pageUrl(path)}${hash})` : `](${SITE}/${target}${hash})`;
  });
}

interface OpenApi {
  paths: Record<string, Record<string, { tags?: string[]; summary?: string; description?: string }>>;
}

export function apiMarkdown(spec: OpenApi): string {
  const groups = new Map<string, string[]>();
  for (const [path, methods] of Object.entries(spec.paths)) {
    for (const [method, operation] of Object.entries(methods)) {
      if (!/^(get|put|post|delete|options|head|patch|trace)$/.test(method)) continue;
      const tag = operation.tags?.[0] ?? 'other';
      const text = [operation.summary, operation.description]
        .filter(Boolean)
        .map((part) => part!.replace(/\s+/g, ' ').replace(/\.$/, ''))
        .join('. ');
      const lines = groups.get(tag) ?? [];
      lines.push(`- \`${method.toUpperCase()} ${path}\`${text ? `: ${text}.` : ''}`);
      groups.set(tag, lines);
    }
  }
  const sections = [...groups].map(([tag, lines]) => `## ${tag}\n\n${lines.join('\n')}`);
  return `# API\n\nEndpoints of the OpenCode server. Request and response schemas are in ${OPENAPI_URL}.\n\n${sections.join('\n\n')}\n`;
}

export async function fetchPage(ref: PageRef, known: ReadonlySet<string>, fetchFn: Fetch = fetch): Promise<DocPage> {
  if (ref.path === API_PAGE) {
    const spec = JSON.parse(await get(OPENAPI_URL, fetchFn, 'json')) as OpenApi;
    return { ...ref, content: apiMarkdown(spec) };
  }
  const file = ref.path === '/docs' ? '/docs/index.md' : `${ref.path}.md`;
  const markdown = await get(`${SITE}${file}`, fetchFn, 'text/markdown');
  return { ...ref, content: absoluteLinks(markdown, known) };
}

/** Runs fn over items, a few at a time. */
export async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}
