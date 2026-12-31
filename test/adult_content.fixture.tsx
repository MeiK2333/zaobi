import { mount } from "nsh";
import { AppShell } from "../src/app/AppShell";
import type { Chapter, MediaItem } from "../src/core/types";
import { registerSource } from "../src/sources/registry";
import { ADULT_CONTENT_CONFIRMATION } from "../src/sources/types";

function adultContentError(): Error {
  const error = new Error("Mock source requires adult content confirmation.") as Error & {
    code: string;
  };
  error.code = ADULT_CONTENT_CONFIRMATION;
  return error;
}

const detailGatedWork: MediaItem = {
  id: "mock-adult:book-1",
  sourceId: "mock-adult",
  externalId: "book-1",
  kind: "novel",
  title: "Detail Gated Work",
  coverUrl: "asset:/icon.png",
  authors: [],
  tags: [],
  updatedAt: 1700000000000,
};

const chapterGatedWork: MediaItem = {
  id: "mock-adult:book-2",
  sourceId: "mock-adult",
  externalId: "book-2",
  kind: "novel",
  title: "Chapter Gated Work",
  coverUrl: "asset:/icon.png",
  authors: [],
  tags: [],
  updatedAt: 1700000000000,
};

const works = [detailGatedWork, chapterGatedWork];

function chaptersFor(work: MediaItem): Chapter[] {
  return [
    {
      id: `${work.id}:ch1`,
      mediaId: work.id,
      externalId: `${work.externalId}/ch1`,
      index: 0,
      title: "Chapter 1",
    },
  ];
}

registerSource({
  id: "mock-adult",
  name: "Mock Adult",
  kinds: ["novel"],
  async discover() {
    return { items: works, hasNext: false };
  },
  async search() {
    return { items: [], hasNext: false };
  },
  async getDetail(externalId, options) {
    if (externalId === "book-1" && !options?.adultContentConfirmed) {
      throw adultContentError();
    }
    const work = works.find((entry) => entry.externalId === externalId) ?? detailGatedWork;
    return { item: work, chapters: chaptersFor(work) };
  },
  async getNovelContent(chapterExternalId, options) {
    if (chapterExternalId.startsWith("book-2/") && !options?.adultContentConfirmed) {
      throw adultContentError();
    }
    return [{ type: "text", text: "Confirmed chapter body" }];
  },
});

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
