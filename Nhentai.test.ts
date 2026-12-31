import { expect, test } from "nsh/test";
import {
  createNhentaiSource,
  normalizeNhentaiId,
  parseNhentaiDirectId,
  parseNhentaiGallery,
  parseNhentaiPages,
  parseNhentaiSearch,
} from "./src/sources/manga/nhentai";
import { getSource } from "./src/sources/registry";
import type { HttpTransport } from "./src/sources/types";
import { nhentaiGalleryFixture, nhentaiSearchFixture } from "./test/nhentai.fixtures";

const FIXED_NOW = Date.parse("2026-12-31T18:00:00+08:00");

function jsonResponse(url: string, bodyText: string) {
  return { url, status: 200, headers: {}, bodyText };
}

test("nhentai search parsing keeps titles, thumbnails and pagination", () => {
  const parsed = parseNhentaiSearch(nhentaiSearchFixture, FIXED_NOW);

  expect(parsed.total).toBe(60);
  expect(parsed.perPage).toBe(25);
  expect(parsed.items.length).toBe(2);
  expect(parsed.items[0]).toEqual({
    id: "nhentai:42",
    sourceId: "nhentai",
    externalId: "42",
    kind: "manga",
    title: "Example Gallery",
    coverUrl: "https://t.nhentai.net/galleries/100/thumb.webp",
    coverReferer: "https://nhentai.net/",
    authors: [],
    tags: [],
    updatedAt: FIXED_NOW,
  });
  expect(parsed.items[1].title).toBe("日本語のみ");
  expect(parsed.items[1].coverUrl).toBe("https://t.nhentai.net/galleries/101/thumb.jpg");
});

test("nhentai gallery detail turns artists into authors and pages into reader assets", () => {
  const detail = parseNhentaiGallery("42", nhentaiGalleryFixture, FIXED_NOW);

  expect(detail.item.id).toBe("nhentai:42");
  expect(detail.item.title).toBe("Example Gallery");
  expect(detail.item.coverUrl).toBe("https://t.nhentai.net/galleries/100/thumb.webp");
  expect(detail.item.authors).toEqual([
    { id: "artist:artist-name", name: "Artist Name" },
    { id: "artist:second-artist", name: "Second Artist" },
  ]);
  expect(detail.item.tags).toEqual([
    { id: "tag:example", name: "example" },
    { id: "language:english", name: "english" },
  ]);
  expect(detail.item.updatedAt).toBe(1700000000 * 1000);
  expect(detail.chapters).toEqual([
    {
      id: "nhentai:42:42",
      mediaId: "nhentai:42",
      externalId: "42",
      index: 0,
      title: "Example Gallery",
      pageCount: 20,
    },
  ]);

  expect(parseNhentaiPages(nhentaiGalleryFixture)).toEqual([
    {
      url: "https://i.nhentai.net/galleries/100/1.jpg",
      referer: "https://nhentai.net/",
      width: 1280,
      height: 1800,
    },
    {
      url: "https://i.nhentai.net/galleries/100/2.png",
      referer: "https://nhentai.net/",
      width: 1280,
      height: 1800,
    },
  ]);
});

test("nhentai accepts bare numbers and gallery URLs as ids", () => {
  expect(normalizeNhentaiId("42")).toBe("42");
  expect(normalizeNhentaiId("#42")).toBe("42");
  expect(normalizeNhentaiId("https://nhentai.net/g/42/")).toBe("42");
  expect(parseNhentaiDirectId("42")).toBe("42");
  expect(parseNhentaiDirectId("https://nhentai.net/g/42/")).toBe("42");
  expect(parseNhentaiDirectId("example")).toBeUndefined();
  expect(() => normalizeNhentaiId("42/extra")).toThrow();
  expect(getSource("nhentai")?.name).toBe("nhentai");
});

test("nhentai adapter browses, searches, opens numeric ids and reads pages", async () => {
  const requested: Array<{ url: string; method: string; referer: string }> = [];
  const transport: HttpTransport = {
    async fetch(req) {
      requested.push({
        url: req.url,
        method: req.method ?? "GET",
        referer: req.headers?.Referer ?? "",
      });
      if (req.url.startsWith("https://nhentai.net/api/v2/search?")) {
        return jsonResponse(req.url, JSON.stringify(nhentaiSearchFixture));
      }
      if (req.url === "https://nhentai.net/api/v2/galleries/42") {
        return jsonResponse(req.url, JSON.stringify(nhentaiGalleryFixture));
      }
      return { url: req.url, status: 404, headers: {}, bodyText: "" };
    },
  };
  const source = createNhentaiSource(transport);

  expect(source.browseTabs).toEqual(["latest", "popular", "weekly", "daily"]);
  expect(source.searchOrders).toEqual(["latest", "popular"]);

  const popular = await source.discover("manga", "popular");
  const weekly = await source.discover("manga", "weekly", "2");
  const search = await source.search("manga", "test", "2", "popular");
  const direct = await source.search("manga", "42");
  const directUrl = await source.search("manga", "https://nhentai.net/g/42/");
  const detail = await source.getDetail("42");
  const pages = await source.getMangaPages?.("42");

  expect(popular.items[0].id).toBe("nhentai:42");
  expect(popular.hasNext).toBe(true);
  expect(popular.nextCursor).toBe("2");
  expect(weekly.nextCursor).toBe("3");
  expect(search.items[1].externalId).toBe("43");
  expect(direct.items.length).toBe(1);
  expect(direct.hasNext).toBe(false);
  expect(directUrl.items[0].id).toBe("nhentai:42");
  expect(detail.chapters?.[0].externalId).toBe("42");
  expect(pages?.length).toBe(2);
  expect(pages?.[0].url).toBe("https://i.nhentai.net/galleries/100/1.jpg");

  expect(requested.map((entry) => entry.url)).toEqual([
    "https://nhentai.net/api/v2/search?query=*&page=1&sort=popular",
    "https://nhentai.net/api/v2/search?query=*&page=2&sort=popular-week",
    "https://nhentai.net/api/v2/search?query=test&page=2&sort=popular",
    "https://nhentai.net/api/v2/galleries/42",
    "https://nhentai.net/api/v2/galleries/42",
    "https://nhentai.net/api/v2/galleries/42",
    "https://nhentai.net/api/v2/galleries/42",
  ]);
  expect(requested.every((entry) => entry.referer === "https://nhentai.net/")).toBe(true);
});
