import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { pageUrl } from './docs.js';
import { splitSections } from './search.js';
import type { DocsStore } from './store.js';

const text = (value: string, isError = false) => ({
  content: [{ type: 'text' as const, text: value }],
  ...(isError && { isError }),
});

const annotations = { readOnlyHint: true, openWorldHint: true };

async function tableOfContents(store: DocsStore): Promise<string> {
  const pages = await store.list();
  const lines = ['# OpenCode documentation', '', `${pages.length} pages`];
  let category: string | undefined;
  for (const page of pages) {
    if (page.category !== category) {
      category = page.category;
      lines.push('', `## ${category || 'Other'}`, '');
    }
    lines.push(`- [${page.title}](${pageUrl(page.path)}): \`${page.path}\``);
  }
  return lines.join('\n');
}

export function createServer(store: DocsStore, version: string): McpServer {
  const server = new McpServer({ name: 'opencode-docs', version });

  server.registerTool(
    'SearchOpenCodeDocs',
    {
      title: 'Search OpenCode docs',
      description:
        'Search the OpenCode documentation. Returns the best matching sections, each with a snippet, a link and the page path. Use GetOpenCodeDocPage to read a result in full.',
      inputSchema: {
        query: z.string().trim().min(1).describe('What to look for, e.g. "add a remote MCP server"'),
        limit: z.number().int().min(1).max(20).default(6).describe('Maximum number of results'),
      },
      annotations,
    },
    async ({ query, limit }) => {
      const hits = store.search(query, limit);
      if (hits.length === 0) {
        return text(`No results for "${query}". Try other words, or list every page with BrowseOpenCodeDocs.`);
      }
      const results = hits.map(({ page, section, url, snippet }, i) => {
        const title = section.level === 1 ? page.title : `${page.title}: ${section.title}`;
        const where = section.level === 1 ? '' : `, section \`${section.anchor}\``;
        return `### ${i + 1}. [${title}](${url})\n${page.category} | path \`${page.path}\`${where}\n\n${snippet}`;
      });
      return text(results.join('\n\n---\n\n'));
    },
  );

  server.registerTool(
    'GetOpenCodeDocPage',
    {
      title: 'Read an OpenCode docs page',
      description:
        'Read an OpenCode documentation page as Markdown, fetched live from opencode.ai. Pass a section to read only that part of a long page.',
      inputSchema: {
        path: z.string().trim().min(1).describe('Page path or URL, e.g. "/docs/mcp-servers"'),
        section: z.string().trim().optional().describe('Section anchor from a search result, e.g. "setup"'),
      },
      annotations,
    },
    async ({ path, section }) => {
      const result = await store.getPage(path);
      if (!result) {
        const word = path.replace(/[?#].*$/, '').replace(/\/+$/, '').split('/').pop()!.toLowerCase();
        const similar = (await store.list()).filter((page) => word && page.path.includes(word)).slice(0, 5);
        const hint = similar.length
          ? `Similar pages:\n${similar.map((page) => `- ${page.path}`).join('\n')}`
          : 'Use BrowseOpenCodeDocs to list every page.';
        return text(`There is no page at ${path}. ${hint}`, true);
      }
      const { page, live } = result;
      let content = page.content;
      if (section) {
        const sections = splitSections(content);
        const match = sections.find(({ anchor }) => anchor === section.replace(/^#/, '').toLowerCase());
        if (!match) {
          const anchors = sections.map(({ anchor }) => `- ${anchor}`).join('\n');
          return text(`${page.path} has no section "${section}". Its sections are:\n${anchors}`, true);
        }
        content = match.full;
      }
      const note = live
        ? ''
        : `\nNote: opencode.ai could not be reached. This is a saved copy from ${store.snapshot.updatedAt.slice(0, 10)} or later.`;
      return text(`Source: ${pageUrl(page.path)}${note}\n\n${content}`);
    },
  );

  server.registerTool(
    'BrowseOpenCodeDocs',
    {
      title: 'List OpenCode docs pages',
      description: 'List every OpenCode documentation page by category.',
      annotations,
    },
    async () => text(await tableOfContents(store)),
  );

  server.registerResource(
    'opencode-docs-index',
    'opencode://docs/index',
    { title: 'OpenCode docs index', mimeType: 'text/markdown' },
    async (uri) => ({
      contents: [{ uri: uri.href, mimeType: 'text/markdown', text: await tableOfContents(store) }],
    }),
  );

  return server;
}
