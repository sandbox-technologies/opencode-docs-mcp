# OpenCode Docs MCP Server

[![npm version](https://img.shields.io/npm/v/opencode-docs-mcp)](https://www.npmjs.com/package/opencode-docs-mcp)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

An MCP server that lets AI agents search and read the [OpenCode](https://opencode.ai/docs/) documentation. It runs on your machine with `npx`, needs no API key, and reads pages live from opencode.ai.

This is a community project. It is not made by the OpenCode team.

## Install

You need Node.js 20 or later. Run the command for your client:

**OpenCode**

```bash
opencode mcp add opencode-docs --global -- npx -y opencode-docs-mcp
```

**Claude Code**

```bash
claude mcp add --scope user opencode-docs -- npx -y opencode-docs-mcp
```

**Codex**

```bash
codex mcp add opencode-docs -- npx -y opencode-docs-mcp
```

**Cursor, Claude Desktop and other clients**

Add this to your client's MCP config file. For Cursor that is `~/.cursor/mcp.json`. For Claude Desktop on macOS it is `~/Library/Application Support/Claude/claude_desktop_config.json`.

```json
{
  "mcpServers": {
    "opencode-docs": {
      "command": "npx",
      "args": ["-y", "opencode-docs-mcp"]
    }
  }
}
```

If a desktop app cannot find `npx`, which is common with nvm, fnm or Volta, use the full path that `which npx` prints as the `command`.

## Tools

| Tool | What it does |
|------|--------------|
| `SearchOpenCodeDocs` | Finds the sections that best match a query, with snippets and links |
| `GetOpenCodeDocPage` | Reads a page, or one section of it, as Markdown |
| `BrowseOpenCodeDocs` | Lists every page by category |

Then ask your agent something like "How do I add a remote MCP server in OpenCode?"

## How it stays current

- The page list comes from [opencode.ai/docs/llms.txt](https://opencode.ai/docs/llms.txt) and is checked when the server starts, then at most once an hour while you use it.
- Pages are read live and cached for an hour.
- Each release includes a copy of the docs. Search uses that copy, plus any page that is new or that you have read since the server started. If opencode.ai cannot be reached, pages come from the copy too, with a note saying so.

The docs cover OpenCode v2. The v1 docs are at [opencode.ai/v1/docs](https://opencode.ai/v1/docs/).

## Upgrading from 1.x

- **The hosted server is gone.** If your config uses `https://tryinspector.com/api/opencode-docs/mcp`, replace it with one of the commands above.
- **The tools have new names.** `search_opencode_docs` is now `SearchOpenCodeDocs`, `get_opencode_doc_page` is `GetOpenCodeDocPage`, and `BrowseOpenCodeDocs` replaces the browse and category tools.
- **Node.js 20 or later is required.**

## Development

```bash
git clone https://github.com/sandbox-technologies/opencode-docs-mcp.git
cd opencode-docs-mcp
npm install
npm test
```

`npm run snapshot` rebuilds the bundled copy in `data/docs.json`. Publishing does this automatically.

## License

[MIT](LICENSE)
