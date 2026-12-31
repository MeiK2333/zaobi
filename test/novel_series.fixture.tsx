import { mount } from "nsh";
import { AppShell } from "../src/app/AppShell";
import { resetDiscoverStore } from "../src/core/discoverStore";
import type { Chapter, MediaItem } from "../src/core/types";
import { registerSource } from "../src/sources/registry";

const item: MediaItem = {
  id: "pixiv-novel:2", sourceId: "pixiv-novel", externalId: "2", kind: "novel",
  title: "Series Work", coverUrl: "asset:/icon.png", authors: [], tags: [], updatedAt: 0,
};
const chapters: Chapter[] = [
  { id: "pixiv-novel:2:1", mediaId: item.id, externalId: "1", index: 0, title: "Chapter 1" },
  { id: "pixiv-novel:2:2", mediaId: item.id, externalId: "2", index: 1, title: "Chapter 2" },
];

registerSource({
  id: "pixiv-novel", name: "Pixiv 小说", kinds: ["novel"], browseTabs: ["daily", "latest"],
  async discover() { return { items: [item], hasNext: false }; },
  async search() { return { items: [], hasNext: false }; },
  async getDetail() { return { item, chapters }; },
  async getNovelContent(chapterId) {
    return [{ type: "text", text: chapterId === "2" ? "Second chapter body" : "First chapter body" }];
  },
});
resetDiscoverStore();

mount(() => (
  <AppShell
    status={{
      mode: "ech", ready: true, configDomain: "cloudflare-ech.com",
      bootstrapDoh: "https://dns.alidns.com/dns-query", cfCidrCount: 22, expiresAt: 1700000000,
    }}
    onSelectNetworkMode={() => undefined}
    onReconnectEch={() => undefined}
  />
));
