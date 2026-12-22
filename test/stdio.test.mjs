import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const entry = fileURLToPath(new URL('../dist/index.js', import.meta.url));
// Blocks the network, so these tests use the bundled snapshot.
const offline = ['--import', 'data:text/javascript,globalThis.fetch=async()=>{throw new Error("offline")}', entry];

test('serves the tools over stdio', async () => {
  const client = new Client({ name: 'test', version: '1.0.0' });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: offline, stderr: 'ignore' }));
  try {
    const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
    assert.equal(client.getServerVersion().version, version);
    const { tools } = await client.listTools();
    assert.deepEqual(tools.map((tool) => tool.name).sort(), ['BrowseOpenCodeDocs', 'GetOpenCodeDocPage', 'SearchOpenCodeDocs']);

    const call = async (name, args = {}) => {
      const result = await client.callTool({ name, arguments: args });
      return { text: result.content[0].text, isError: result.isError };
    };
    assert.match((await call('SearchOpenCodeDocs', { query: 'add a remote MCP server' })).text, /\/docs\/mcp-servers/);
    assert.match((await call('BrowseOpenCodeDocs')).text, /`\/docs\/mcp-servers`/);
    const saved = await call('GetOpenCodeDocPage', { path: 'mcp-servers', section: 'setup' });
    assert.match(saved.text, /saved copy/);
    assert.match(saved.text, /## Setup/);
    assert.equal((await call('GetOpenCodeDocPage', { path: 'mcp-servers', section: 'nope' })).isError, true);
    const missing = await call('GetOpenCodeDocPage', { path: '/docs/mcp' });
    assert.equal(missing.isError, true);
    assert.match(missing.text, /- \/docs\/mcp-servers/);
    const index = await client.readResource({ uri: 'opencode://docs/index' });
    assert.match(index.contents[0].text, /# OpenCode documentation/);
  } finally {
    await client.close();
  }
});

test('writes only MCP messages to stdout, and exits when stdin closes', async () => {
  const child = spawn(process.execPath, offline);
  let stdout = '';
  let stderr = '';
  child.stdout.on('data', (data) => (stdout += data));
  child.stderr.on('data', (data) => (stderr += data));
  const params = { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } };
  child.stdin.end(`${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params })}\n`);
  const code = await new Promise((resolve) => child.on('close', resolve));
  assert.equal(code, 0);
  assert.match(stderr, /Could not update the page list/);
  const lines = stdout.trim().split('\n');
  assert.equal(lines.length, 1);
  assert.equal(JSON.parse(lines[0]).id, 1);
});
