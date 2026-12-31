import { batch, signal } from "nsh";
import { requestErrorMessage } from "./errors";
import { getSource } from "../sources/registry";
import type { BrowseTab, SearchOrder } from "../sources/types";
import type { MediaItem } from "./types";

type DiscoverStore = ReturnType<typeof createDiscoverStore>;
const stores = new Map<string, DiscoverStore>();

/** One in-memory browsing session per source, including separate Pixiv sections. */
export function discoverStore(sourceId: string): DiscoverStore {
  let store = stores.get(sourceId);
  if (!store) {
    store = createDiscoverStore(sourceId);
    stores.set(sourceId, store);
  }
  return store;
}

function createDiscoverStore(sourceId: string) {
  const source = getSource(sourceId);
  const browseTabs: readonly BrowseTab[] = source?.browseTabs?.length ? source.browseTabs : ["popular"];
  const searchOrders: readonly SearchOrder[] = source?.searchOrders ?? [];
  const tab = signal<BrowseTab>(browseTabs[0]);
  const order = signal<SearchOrder>(searchOrders[0] ?? "latest");
  const draft = signal("");
  // Editing the search box must not change which query owns the pagination cursor.
  const query = signal("");
  const items = signal<MediaItem[]>([]);
  const cursor = signal<string | undefined>(undefined);
  const status = signal<"idle" | "loading" | "ready" | "error">("idle");
  const error = signal<string | null>(null);
  const scrollY = signal(0);
  let runId = 0;
  let failedCursor: string | undefined;

  function clearResults() {
    items.set([]);
    cursor.set(undefined);
    scrollY.set(0);
    error.set(null);
    failedCursor = undefined;
  }

  function activeOrder(): SearchOrder | undefined {
    return searchOrders.find((entry) => entry === order());
  }

  async function load(q: string, section: BrowseTab, page?: string, requestedOrder?: SearchOrder): Promise<void> {
    const source = getSource(sourceId);
    if (!source) return;
    const selectedOrder = q
      ? searchOrders.find((entry) => entry === (requestedOrder ?? order()))
      : undefined;
    const currentRun = ++runId;
    batch(() => {
      if (q !== query() || section !== tab() || (q && selectedOrder !== order())) clearResults();
      query.set(q);
      tab.set(section);
      if (selectedOrder) order.set(selectedOrder);
      status.set("loading");
      error.set(null);
    });
    try {
      const result = q
        ? await source.search(source.kinds[0], q, page, selectedOrder)
        : await source.discover(source.kinds[0], section, page);
      if (currentRun !== runId) return;
      batch(() => {
        items.set(page ? [...items(), ...result.items] : result.items);
        cursor.set(result.hasNext ? result.nextCursor : undefined);
        if (!page) scrollY.set(0);
        status.set("ready");
      });
    } catch (err) {
      if (currentRun !== runId) return;
      failedCursor = page;
      batch(() => {
        error.set(requestErrorMessage(err));
        status.set("error");
      });
    }
  }

  return {
    draft: () => draft(),
    setDraft: (text: string) => draft.set(text),
    items: () => items(),
    browseTabs: () => browseTabs,
    searchOrders: () => searchOrders,
    browseTab: () => tab(),
    searching: () => query() !== "",
    order: () => activeOrder(),
    scrollY: () => scrollY(),
    setScrollY: (y: number) => scrollY.set(Math.max(0, y)),
    loading: () => status() === "idle" || status() === "loading",
    error: () => error(),
    hasNext: () => cursor() !== undefined,
    async activate() {
      if (status() !== "idle") return;
      const q = query();
      const section = tab();
      // Read dependencies in the page effect, but publish loading outside that effect.
      await Promise.resolve();
      if (status() === "idle") {
        return load(q, section);
      }
    },
    submit() {
      const q = draft().trim();
      if (!q) {
        draft.set("");
        return load("", tab());
      }
      if (status() === "loading" && query() === q && activeOrder() === order()) return;
      return load(q, tab());
    },
    selectTab(next: BrowseTab) {
      if (query() || !browseTabs.includes(next)) return;
      if (tab() === next && status() !== "idle") return;
      draft.set("");
      return load("", next);
    },
    selectOrder(next: SearchOrder) {
      if (!query() || !searchOrders.includes(next) || order() === next) return;
      return load(query(), tab(), undefined, next);
    },
    endSearch() {
      if (!query()) return;
      draft.set("");
      return load("", tab());
    },
    loadMore() {
      if (status() === "ready" && cursor() !== undefined) return load(query(), tab(), cursor());
    },
    retry() {
      if (status() === "error") return load(query(), tab(), failedCursor);
    },
    invalidateSearch() {
      if (!query()) return;
      runId++;
      batch(() => {
        clearResults();
        status.set("idle");
      });
    },
    /** Clear the whole session so the next activation starts at the initial page. */
    invalidate() {
      runId++;
      batch(() => {
        draft.set("");
        query.set("");
        tab.set(browseTabs[0]);
        order.set(searchOrders[0] ?? "latest");
        clearResults();
        status.set("idle");
      });
    },
  };
}

/** Keep the submitted query; each section refetches when it becomes visible. */
export function invalidatePixivSearch(): void {
  stores.get("pixiv")?.invalidateSearch();
  stores.get("pixiv-novel")?.invalidateSearch();
}

/** Reset a source to its initial session before it is shown again. */
export function invalidateDiscover(sourceId: string): void {
  stores.get(sourceId)?.invalidate();
}

/** Test fixtures reset the session before mounting their shell. */
export function resetDiscoverStore(): void {
  stores.clear();
}
