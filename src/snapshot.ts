/** Rebuilds data/docs.json, the copy that ships with the package. */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fetchList, fetchPage, mapLimit, type Snapshot } from './docs.js';

const file = new URL('../data/docs.json', import.meta.url);
const refs = await fetchList();
const known = new Set(refs.map((ref) => ref.path));
// Any failed page fails the run, so an incomplete snapshot is never saved.
const pages = await mapLimit(refs, 6, (ref) => fetchPage(ref, known));

const old = existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as Snapshot) : undefined;
if (JSON.stringify(old?.pages) === JSON.stringify(pages)) {
  console.log(`No changes (${pages.length} pages)`);
} else {
  const snapshot: Snapshot = { updatedAt: new Date().toISOString(), pages };
  writeFileSync(file, `${JSON.stringify(snapshot, null, 1)}\n`);
  console.log(`Saved ${pages.length} pages`);
}
