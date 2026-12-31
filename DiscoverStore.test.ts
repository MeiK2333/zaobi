import { expect, open, test } from "nsh/test";
import { setLocale } from "nsh/i18n";
import {
  discoverStore,
  invalidateDiscover,
  invalidatePixivSearch,
  resetDiscoverStore,
} from "./src/core/discoverStore";
import { STRICT_MODE_BLOCKED } from "./src/core/errors";
import type { MediaItem } from "./src/core/types";
import { registerSource } from "./src/sources/registry";
import type { SourceAdapter } from "./src/sources/types";

function page(title: string, nextCursor?: string) {
  const item: MediaItem = {
    id: `test:${title}`, sourceId: "test", externalId: title, kind: "novel", title,
    coverUrl: "asset:/icon.png", authors: [], tags: [], updatedAt: 0,
  };
  return { items: [item], hasNext: nextCursor !== undefined, nextCursor };
}

function mockSource(
  id: string,
  search: SourceAdapter["search"],
  capabilities: Pick<SourceAdapter, "browseTabs" | "searchOrders"> = {},
) {
  registerSource({
    id, name: id, kinds: ["novel"], search, ...capabilities,
    async discover(_kind, tab) { return page(`${id}:${tab}`); },
    async getDetail() { throw new Error("unexpected detail"); },
  });
  return discoverStore(id);
}

test("Search keeps its query while sorting and paginating; browse tabs stay separate", async () => {
  resetDiscoverStore();
  let fail = true;
  const first = mockSource(
    "first",
    async (_kind, query, cursor, order) => {
      const title = `${query}:${order ?? "fixed"}`;
      if (!cursor) return page(title, "next");
      if (fail) {
        fail = false;
        throw new Error("retry page");
      }
      return page(`${title}:${cursor}`);
    },
    { browseTabs: ["popular", "updated"], searchOrders: ["latest", "oldest"] },
  );
  await first.activate();
  expect(first.items()[0].title).toBe("first:popular");
  first.setDraft("original");
  await first.submit();
  first.setScrollY(99);
  first.setDraft("not submitted");
  const second = mockSource("second", async () => page("unused"));
  await second.activate();
  await first.activate();
  expect(first.scrollY()).toBe(99);
  expect(first.items()[0].title).toBe("original:latest");
  await first.loadMore();
  expect(first.error()).toBe("retry page");
  expect(first.items()[0].title).toBe("original:latest");
  await first.retry();
  expect(first.items().map((item) => item.title)).toEqual(["original:latest", "original:latest:next"]);
  expect(first.scrollY()).toBe(99);
  expect(second.items()[0].title).toBe("second:popular");
  await first.selectOrder("oldest");
  expect(first.searching()).toBe(true);
  expect(first.draft()).toBe("not submitted");
  expect(first.order()).toBe("oldest");
  expect(first.scrollY()).toBe(0);
  expect(first.items()[0].title).toBe("original:oldest");
  await first.loadMore();
  expect(first.items().map((item) => item.title)).toEqual(["original:oldest", "original:oldest:next"]);
  await first.selectTab("updated");
  expect(first.searching()).toBe(true);
  await first.endSearch();
  expect(first.searching()).toBe(false);
  expect(first.draft()).toBe("");
  expect(first.scrollY()).toBe(0);
  expect(first.items()[0].title).toBe("first:popular");
  await first.selectTab("updated");
  expect(first.browseTab()).toBe("updated");
  expect(first.items()[0].title).toBe("first:updated");
});

test("Pixiv search changes invalidate both sections, not rankings, and reject late responses", async () => {
  resetDiscoverStore();
  let finish!: () => void;
  const waiting = new Promise<void>((resolve) => { finish = resolve; });
  let calls = 0;
  const art = mockSource("pixiv", async (_kind, query) => {
    if (++calls === 1) {
      await waiting;
      return page("old");
    }
    return page(`new:${query}`);
  });
  const novels = mockSource("pixiv-novel", async (_kind, query) => page(query));
  await novels.activate();
  art.setDraft("art");
  const old = art.submit();
  invalidatePixivSearch();
  expect(novels.items()[0].title).toBe("pixiv-novel:popular");
  await art.activate();
  finish();
  await old;
  expect(art.items()[0].title).toBe("new:art");
  novels.setDraft("novel");
  await novels.submit();
  invalidatePixivSearch();
  expect(novels.items()).toEqual([]);
  expect(art.items()).toEqual([]);
  await novels.activate();
  expect(novels.items()[0].title).toBe("novel");
});

test("Invalidating a source resets its session so the default page reloads", async () => {
  resetDiscoverStore();
  let loads = 0;
  registerSource({
    id: "reset-me",
    name: "reset-me",
    kinds: ["novel"],
    browseTabs: ["popular", "latest"],
    searchOrders: ["latest", "oldest"],
    async discover(_kind, tab) {
      loads += 1;
      return page(`reloaded:${tab}`);
    },
    async search(_kind, query) {
      return page(`searched:${query}`);
    },
    async getDetail() {
      throw new Error("unexpected detail");
    },
  });
  const store = discoverStore("reset-me");

  await store.activate();
  expect(store.items().length).toBe(1);
  expect(loads).toBe(1);
  await store.selectTab("latest");
  store.setDraft("saved");
  await store.submit();
  store.setDraft("draft");
  await store.selectOrder("oldest");
  store.setScrollY(40);
  expect(store.searching()).toBe(true);

  invalidateDiscover("reset-me");
  expect(store.items()).toEqual([]);
  expect(store.draft()).toBe("");
  expect(store.searching()).toBe(false);
  expect(store.browseTab()).toBe("popular");
  expect(store.order()).toBe("latest");
  expect(store.scrollY()).toBe(0);
  expect(store.error()).toBe(null);
  expect(store.loading()).toBe(true);

  await store.activate();
  expect(loads).toBe(3);
  expect(store.items()[0].title).toBe("reloaded:popular");
});

test("Strict-mode failures explain the mode instead of showing the native error", async () => {
  resetDiscoverStore();
  setLocale("zh-CN");
  const store = mockSource("strict", async () => {
    const error = new Error(
      "network request to https://www.dingdian-xiaoshuo.com/ failed: error sending request for url",
    ) as Error & { code: string };
    error.code = STRICT_MODE_BLOCKED;
    throw error;
  });
  store.setDraft("novel");
  await store.submit();

  expect(store.error()).toBe(
    "严格模式下无法访问这个站点。该模式只允许它支持的加密连接，可在设置中切换到混合模式或直连后重试。",
  );
});

test("Mounted Pixiv search keeps its sort and reloads the submitted query after switching sites", async () => {
  const app = await open("./test/discover_search.fixture.tsx", { locale: "zh-CN" });
  expect(app.texts()).toContain("日榜");
  await app.type("id:discover-search", "art");
  await app.press("role:button[搜索]");
  expect(app.texts()).toContain("official:art:latest");
  expect(app.texts()).not.toContain("日榜");
  await app.press("role:button[最早]");
  expect(app.texts()).toContain("official:art:oldest");
  expect(app.texts()).not.toContain("official:art:latest");
  await app.press("role:tab[小说]");
  expect(app.texts()).not.toContain("official:art:oldest");
  expect(app.texts()).toContain("日榜");
  await app.press("role:tab[插画]");
  expect(app.texts()).toContain("official:art:oldest");
  await app.press("role:button[Change endpoint]");
  expect(app.texts()).toContain("alternate:art:oldest");
  expect(app.texts()).not.toContain("official:art:oldest");
  await app.press("role:button[结束搜索]");
  expect(app.texts()).toContain("日榜");
  expect(app.texts()).not.toContain("结束搜索");
});
