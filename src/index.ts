#!/usr/bin/env node
// stdout carries MCP messages, so everything else must go to stderr.
import { readFileSync } from 'node:fs';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import type { Snapshot } from './docs.js';
import { createServer } from './server.js';
import { DocsStore } from './store.js';

const readJson = (file: string) => JSON.parse(readFileSync(new URL(file, import.meta.url), 'utf8'));

const { version } = readJson('../package.json') as { version: string };
const store = new DocsStore(readJson('../data/docs.json') as Snapshot);

await createServer(store, version).connect(new StdioServerTransport());
void store.refreshList();
