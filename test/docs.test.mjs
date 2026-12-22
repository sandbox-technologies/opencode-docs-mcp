import assert from 'node:assert/strict';
import { test } from 'node:test';
import { apiMarkdown, fetchPage, normalizePath, parseList } from '../dist/docs.js';
import { DocsSearch, splitSections } from '../dist/search.js';
import { DocsStore } from '../dist/store.js';

const LIST = `# Docs

## Docs

- [Intro](https://opencode.ai/docs/)

### Configure

- [MCP servers](https://opencode.ai/docs/mcp-servers/)

## Console

- [Intro](https://opencode.ai/docs/console/)
- [Elsewhere](https://example.com/docs/x/)
`;

/** Serves the given URLs. Like the real site, sends HTML for anything else. */
function fakeFetch(files) {
  const calls = [];
  const fn = async (url) => {
    calls.push(url);
    const file = files[url];
    if (file instanceof Error) throw file;
    const type = url.endsWith('.txt') ? 'text/plain' : url.endsWith('.json') ? 'application/json' : 'text/markdown';
    return new Response(file ?? '<html></html>', { headers: { 'content-type': file === undefined ? 'text/html' : type } });
  };
  return Object.assign(fn, { calls });
}

const page = (path, content, title = path) => ({ path, title, category: 'Docs', content });
const snapshot = (...pages) => ({ updatedAt: '2026-12-21T00:00:00.000Z', pages });
const makeStore = (files, ...pages) => {
  const fetchFn = fakeFetch(files);
  return { fetchFn, store: new DocsStore(snapshot(...pages), fetchFn, () => {}) };
};
const LLMS = 'https://opencode.ai/docs/llms.txt';
const MCP = 'https://opencode.ai/docs/mcp-servers.md';

test('normalizePath accepts the ways a page can be named', () => {
  for (const input of ['mcp-servers', '/mcp-servers', 'docs/mcp-servers', '/docs/mcp-servers/', '/docs/mcp-servers.md', 'https://opencode.ai/docs/mcp-servers/#setup']) {
    assert.equal(normalizePath(input), '/docs/mcp-servers');
  }
  for (const input of ['/', '', '/docs/', 'https://opencode.ai/docs', '/docs/index.md']) assert.equal(normalizePath(input), '/docs');
});

test('parseList reads pages and nested categories', () => {
  assert.deepEqual(parseList(LIST), [
    { path: '/docs', title: 'Intro', category: 'Docs' },
    { path: '/docs/mcp-servers', title: 'MCP servers', category: 'Docs > Configure' },
    { path: '/docs/console', title: 'Intro', category: 'Console' },
  ]);
});

test('fetchPage makes links absolute and rejects HTML', async () => {
  const known = new Set(['/docs/config']);
  const fetchFn = fakeFetch({ [MCP]: '[a](/config#x) [b](/changelog) [c](#here) [d](https://x.dev/y)' });
  const { content } = await fetchPage({ path: '/docs/mcp-servers' }, known, fetchFn);
  assert.equal(content, '[a](https://opencode.ai/docs/config/#x) [b](https://opencode.ai/changelog) [c](#here) [d](https://x.dev/y)');
  await assert.rejects(fetchPage({ path: '/docs/gone' }, known, fetchFn), /expected text\/markdown/);
});

test('apiMarkdown groups endpoints by tag', () => {
  const markdown = apiMarkdown({ paths: { '/api/info': { parameters: [], get: { tags: ['server'], summary: 'Get info', description: 'All of it.' } } } });
  assert.match(markdown, /## server\n\n- `GET \/api\/info`: Get info\. All of it\.\n/);
});

test('splitSections ignores headings in code and numbers repeated anchors', () => {
  const sections = splitSections('# T\n\n## Set `up`\n```sh\n# comment\n```\n### Deep\nx\n## Set up\ny');
  assert.deepEqual(sections.map((s) => s.anchor), ['t', 'set-up', 'deep', 'set-up-1']);
  assert.match(sections[1].full, /### Deep\nx$/);
  assert.doesNotMatch(sections[1].body, /Deep/);
});

test('search ranks heading matches first and links to the section', () => {
  const search = new DocsSearch([
    page('/docs/a', '# A\n\nKeybinds are mentioned here.'),
    page('/docs/b', '# B\n\nIntro.\n\n## Keybinds\n\nChange them.'),
  ]);
  const [first, second] = search.search('keybinds', 5);
  assert.equal(first.url, 'https://opencode.ai/docs/b/#keybinds');
  assert.equal(second.url, 'https://opencode.ai/docs/a/');
});

test('getPage returns the live page, caches it, and updates search', async () => {
  const { store, fetchFn } = makeStore({ [LLMS]: LIST, [MCP]: '# MCP\n\nzebra' }, page('/docs/mcp-servers', '# MCP\n\nold'));
  assert.equal(store.search('zebra', 5).length, 0);
  const result = await store.getPage('mcp-servers');
  assert.equal(result.live, true);
  assert.match(result.page.content, /zebra/);
  assert.equal(store.search('zebra', 5).length, 1);
  await store.settled();
  const before = fetchFn.calls.length;
  await store.getPage('mcp-servers');
  assert.equal(fetchFn.calls.length, before);
});

test('pages that are newer than the snapshot become searchable', async () => {
  const { store } = makeStore({ [LLMS]: LIST, [MCP]: '# MCP\n\nzebra' }, page('/docs', '# Intro\n\nhi'), page('/docs/removed', '# R\n\nremoved'));
  await store.refreshList();
  await store.settled();
  assert.equal(store.search('zebra', 5).length, 1);
  assert.equal(await store.getPage('removed'), undefined);
});

test('works offline from the snapshot', async () => {
  const down = new Error('offline');
  const { store } = makeStore({ [LLMS]: down, [MCP]: down }, page('/docs/mcp-servers', '# MCP\n\nsaved'));
  const result = await store.getPage('mcp-servers');
  assert.equal(result.live, false);
  assert.match(result.page.content, /saved/);
  assert.equal((await store.list()).length, 1);
});

test('a listed page that was never read reports an error', async () => {
  const { store } = makeStore({ [LLMS]: LIST });
  await assert.rejects(store.getPage('mcp-servers'), /no saved copy/);
});
