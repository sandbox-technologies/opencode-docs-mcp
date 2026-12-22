import { fetchList, fetchPage, mapLimit, normalizePath, type DocPage, type Fetch, type Snapshot } from './docs.js';
import { DocsSearch, type SearchHit } from './search.js';

const FRESH_MS = 60 * 60 * 1000;
const RETRY_MS = 60 * 1000;

export interface PageResult {
  page: DocPage;
  /** False when opencode.ai could not be reached and this is the saved copy */
  live: boolean;
}

/** Starts from the bundled snapshot and replaces it with live pages as they are read. */
export class DocsStore {
  private pages: Map<string, DocPage>;
  private freshUntil = new Map<string, number>();
  private listDueAt = 0;
  private refreshing?: Promise<void>;
  private filling?: Promise<void>;
  private searchIndex?: DocsSearch;

  constructor(
    readonly snapshot: Snapshot,
    private fetchFn: Fetch = fetch,
    private log: (message: string) => void = (message) => console.error(message),
  ) {
    this.pages = new Map(snapshot.pages.map((page) => [page.path, page]));
  }

  /** Updates the page list if it is due. Never rejects. */
  refreshList(): Promise<void> {
    if (this.refreshing) return this.refreshing;
    if (Date.now() < this.listDueAt) return Promise.resolve();
    this.refreshing = this.updateList().finally(() => (this.refreshing = undefined));
    return this.refreshing;
  }

  private async updateList(): Promise<void> {
    try {
      const refs = await fetchList(this.fetchFn);
      this.pages = new Map(refs.map((ref) => [ref.path, { ...ref, content: this.pages.get(ref.path)?.content ?? '' }]));
      this.searchIndex = undefined;
      this.listDueAt = Date.now() + FRESH_MS;
      this.filling ??= this.fillNewPages().finally(() => (this.filling = undefined));
    } catch (error) {
      this.listDueAt = Date.now() + RETRY_MS;
      this.log(`Could not update the page list, using the saved copy: ${error}`);
    }
  }

  /** Reads pages that are newer than the snapshot, so that search can find them. */
  private async fillNewPages(): Promise<void> {
    const missing = [...this.pages.values()].filter((page) => !page.content);
    await mapLimit(missing, 6, async (page) => void (await this.fetchLive(page)));
  }

  /** Resolves once background work has finished. */
  async settled(): Promise<void> {
    await this.refreshing;
    await this.filling;
  }

  private async fetchLive(page: DocPage): Promise<DocPage | undefined> {
    try {
      const { path, title, category } = page;
      const live = await fetchPage({ path, title, category }, new Set(this.pages.keys()), this.fetchFn);
      this.freshUntil.set(path, Date.now() + FRESH_MS);
      if (this.pages.has(path) && live.content !== this.pages.get(path)!.content) {
        this.pages.set(path, live);
        this.searchIndex = undefined;
      }
      return live;
    } catch (error) {
      this.log(`Could not read ${page.path}: ${error}`);
      return undefined;
    }
  }

  async list(): Promise<DocPage[]> {
    await this.refreshList();
    return [...this.pages.values()];
  }

  /** Returns undefined if there is no such page. Throws if it exists but cannot be read. */
  async getPage(input: string): Promise<PageResult | undefined> {
    const path = normalizePath(input);
    await this.refreshList();
    const saved = this.pages.get(path);
    if (!saved) return undefined;
    if (Date.now() < (this.freshUntil.get(path) ?? 0)) return { page: saved, live: true };
    const live = await this.fetchLive(saved);
    if (live) return { page: live, live: true };
    if (!saved.content) throw new Error(`Could not read ${path} from opencode.ai, and there is no saved copy.`);
    return { page: saved, live: false };
  }

  search(query: string, limit: number): SearchHit[] {
    void this.refreshList();
    this.searchIndex ??= new DocsSearch(this.pages.values());
    return this.searchIndex.search(query, limit);
  }
}
