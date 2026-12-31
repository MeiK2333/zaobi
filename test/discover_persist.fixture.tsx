import { mount, Storage } from "nsh";
import { AppShell } from "../src/app/AppShell";
import { resetDiscoverStore } from "../src/core/discoverStore";
import { pixivSearchSite } from "../src/core/pixivSettings";
import { listSites } from "../src/sites/registry";
import { registerSource } from "../src/sources/registry";

resetDiscoverStore();

for (const kind of ["illustration", "novel"] as const) {
  const id = kind === "novel" ? "pixiv-novel" : "pixiv";
  let searches = 0;
  registerSource({
    id, name: kind === "novel" ? "Pixiv 小说" : "Pixiv", kinds: [kind],
    browseTabs: kind === "novel" ? ["daily", "latest"] : ["daily", "rookie"],
    searchOrders: ["latest", "oldest"],
    async discover() { return { items: [], hasNext: false }; },
    async search(_, query) {
      await Storage.setItem(`test.searches.${id}`, String(++searches));
      return {
        items: [{
          id: `${id}:1`, sourceId: id, externalId: "1", kind,
          title: `${kind}:${pixivSearchSite()}:${query}`,
          coverUrl: "asset:/icon.png", authors: [], tags: [], updatedAt: 0,
        }],
        hasNext: false,
      };
    },
    async getDetail() { throw new Error("unexpected detail"); },
  });
}

registerSource({
  id: "mock-novel",
  name: "Mock Novel",
  kinds: ["novel"],
  async discover() {
    return {
      items: [
        {
          id: "mock-novel:book-1",
          sourceId: "mock-novel",
          externalId: "book-1",
          kind: "novel",
          title: "Persistent Novel Title",
          coverUrl: "asset:/icon.png",
          authors: [{ id: "a1", name: "Author One" }],
          tags: [],
          updatedAt: 1700000000000,
        },
        {
          id: "mock-novel:book-2",
          sourceId: "mock-novel",
          externalId: "book-2",
          kind: "novel",
          title: "Second Mobile Column Title",
          coverUrl: "asset:/icon.png",
          authors: [{ id: "a2", name: "Author Two" }],
          tags: [],
          updatedAt: 1700000000000,
        },
      ],
      hasNext: false,
    };
  },
  async search(_kind, q) {
    return {
      items: [
        {
          id: "mock-novel:book-1",
          sourceId: "mock-novel",
          externalId: "book-1",
          kind: "novel",
          title: `Result for ${q}`,
          coverUrl: "asset:/icon.png",
          authors: [{ id: "a1", name: "Author One" }],
          tags: [],
          updatedAt: 1700000000000,
        },
      ],
      hasNext: false,
    };
  },
  async getDetail() {
    return {
      item: {
        id: "mock-novel:book-1",
        sourceId: "mock-novel",
        externalId: "book-1",
        kind: "novel",
        title: "Persistent Novel Title",
        coverUrl: "asset:/icon.png",
        authors: [{ id: "a1", name: "Author One" }],
        tags: [{ name: "mock-tag" }],
        summary: "Detail summary",
        updatedAt: 1700000000000,
      },
      chapters: [
        {
          id: "mock-novel:book-1:ch1",
          mediaId: "mock-novel:book-1",
          externalId: "ch1",
          index: 0,
          title: "Chapter 1",
        },
      ],
    };
  },
});

registerSource({
  id: "mock-slow",
  name: "Mock Slow",
  kinds: ["novel"],
  async discover() {
    await new Promise(() => undefined);
    return { items: [], hasNext: false };
  },
  async search() {
    await new Promise(() => undefined);
    return { items: [], hasNext: false };
  },
  async getDetail() {
    throw new Error("not used");
  },
});

// The 1200pt desktop test uses three columns; keep its last row short.
if (listSites().length % 3 === 0) {
  registerSource({
    id: "mock-last-row",
    name: "Mock Last Row",
    kinds: ["novel"],
    async discover() { return { items: [], hasNext: false }; },
    async search() { return { items: [], hasNext: false }; },
    async getDetail() { throw new Error("not used"); },
  });
}

mount(() => (
  <AppShell
    status={{
      mode: "ech",
      ready: true,
      configDomain: "cloudflare-ech.com",
      bootstrapDoh: "https://dns.alidns.com/dns-query",
      cfCidrCount: 22,
      expiresAt: 1700000000,
    }}
    onSelectNetworkMode={() => undefined}
  />
));
