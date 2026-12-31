import { expect, test } from "nsh/test";
import {
  createBiquge365Source,
  parseBiquge365AuthorListHtml,
  parseBiquge365ChaptersHtml,
  parseBiquge365ContentHtml,
  parseBiquge365DetailHtml,
  parseBiquge365PageCount,
  parseBiquge365SearchListHtml,
  parseBiquge365SortListHtml,
} from "./src/sources/novel/biquge365";
import { NOVEL_CONTENT_EMPTY } from "./src/sources/types";
import type { HttpTransport } from "./src/sources/types";
import {
  biquge365AuthorHtml,
  biquge365CatalogHtml,
  biquge365ChapterHtml,
  biquge365DetailHtml,
  biquge365HomeHtml,
  biquge365SearchHtml,
  biquge365SortHtml,
} from "./test/biquge365.fixtures";

const FIXED_NOW = Date.parse("2026-12-31T17:00:00+08:00");
const HOME_URL = "https://www.biquge365.net/";
const SEARCH_URL = "https://www.biquge365.net/s.php";
const BOOK_URL = "https://www.biquge365.net/book/39884/";
const CATALOG_URL = "https://www.biquge365.net/newbook/39884/";
const CHAPTER_URL = "https://www.biquge365.net/chapter/39884/69449442.html";

interface RecordedRequest {
  url: string;
  method: string;
  body?: string;
}

function transportFor(bodyFor: (url: string) => string | undefined): {
  transport: HttpTransport;
  requests: RecordedRequest[];
} {
  const requests: RecordedRequest[] = [];
  return {
    requests,
    transport: {
      async fetch(req) {
        requests.push({
          url: req.url,
          method: req.method ?? "GET",
          ...(req.body ? { body: req.body } : {}),
        });
        const bodyText = bodyFor(req.url);
        if (bodyText === undefined) {
          return { url: req.url, status: 404, headers: {}, bodyText: "" };
        }
        return { url: req.url, status: 200, headers: {}, bodyText };
      },
    },
  };
}

test("Biquge365 search cards map the real result rows", () => {
  const items = parseBiquge365SearchListHtml(biquge365SearchHtml, FIXED_NOW);

  expect(items.map((item) => item.externalId)).toEqual(["254362", "185262"]);
  expect(items[0].id).toBe("biquge365:254362");
  expect(items[0].sourceId).toBe("biquge365");
  expect(items[0].kind).toBe("novel");
  expect(items[0].title).toBe("凡人修仙：功法不对劲？这是好事啊！");
  expect(items[0].coverUrl).toBe("");
  expect(items[0].coverReferer).toBe("https://www.biquge365.net/");
  expect(items[0].authors).toEqual([{ id: "一头胖龙猫", name: "一头胖龙猫" }]);
  expect(items[0].tags).toEqual([{ id: "1", name: "玄幻魔法" }]);
  expect(items[0].status).toBe("unknown");
  expect(items[0].updatedAt).toBe(Date.parse("2026-12-26T00:00:00+08:00"));
  expect(items[1].authors).toEqual([
    { id: "喜欢牛皮菜的紫金锤", name: "喜欢牛皮菜的紫金锤" },
  ]);
  expect(items[1].tags).toEqual([{ id: "2", name: "仙侠修真" }]);
});

test("Biquge365 list parsing deduplicates repeated cards", () => {
  const firstCard = biquge365SearchHtml.match(/<li>[\s\S]*?<\/li>/)?.[0] ?? "";
  const duplicated = biquge365SearchHtml.replace(/<\/ul>$/, `${firstCard}</ul>`);

  const items = parseBiquge365SearchListHtml(duplicated, FIXED_NOW);

  expect(items.map((item) => item.externalId)).toEqual(["254362", "185262"]);
});

test("Biquge365 author and category pages map real rows and page count", () => {
  const authorItems = parseBiquge365AuthorListHtml(biquge365AuthorHtml, FIXED_NOW);
  const sortItems = parseBiquge365SortListHtml(biquge365SortHtml, FIXED_NOW);

  expect(authorItems.map((item) => item.externalId)).toEqual(["486612", "610051"]);
  expect(authorItems[0].title).toBe("星路仙踪");
  expect(authorItems[0].tags).toEqual([{ id: "3", name: "都市言情" }]);
  expect(sortItems.map((item) => item.externalId)).toEqual(["999162", "989162"]);
  expect(sortItems[0].title).toBe("让你当领主，你把诸天捞空");
  expect(sortItems[0].authors).toEqual([{ name: "云海垣" }]);
  expect(sortItems[0].updatedAt).toBe(Date.parse("2026-12-31T00:00:00+08:00"));
  expect(parseBiquge365PageCount(biquge365SortHtml)).toBe(1788);
});

test("Biquge365 detail parsing maps metadata and the latest-chapter fallback", () => {
  const parsed = parseBiquge365DetailHtml(biquge365DetailHtml, "39884", FIXED_NOW);

  expect(parsed.item.id).toBe("biquge365:39884");
  expect(parsed.item.title).toBe("大梦主");
  expect(parsed.item.coverUrl).toBe(
    "https://www.biquge365.net/files/article/image/38/38894/38894s.jpg",
  );
  expect(parsed.item.authors).toEqual([{ id: "忘语", name: "忘语" }]);
  expect(parsed.item.tags).toEqual([{ id: "2", name: "仙侠修真" }]);
  expect(parsed.item.status).toBe("ongoing");
  expect(parsed.item.updatedAt).toBe(Date.parse("2022-07-22T10:10:08+08:00"));
  expect(parsed.item.summary?.startsWith("一个从小体弱多病的富商之子")).toBe(true);
  expect(parsed.item.summary).not.toContain("简介：");
  expect(parsed.fallbackChapters.map((chapter) => chapter.externalId)).toEqual([
    "39884/76187507",
    "39884/86187507",
  ]);
  expect(parsed.fallbackChapters.map((chapter) => chapter.index)).toEqual([0, 1]);
  expect(parsed.fallbackChapters[0].title).toBe("第两千零八十章 大势");
});

test("Biquge365 catalog parsing uses only the full chapter list in order", () => {
  const chapters = parseBiquge365ChaptersHtml(
    biquge365CatalogHtml,
    "biquge365:39884",
    "39884",
  );

  expect(chapters).toEqual([
    {
      id: "biquge365:39884:39884/69449442",
      mediaId: "biquge365:39884",
      externalId: "39884/69449442",
      index: 0,
      title: "序章",
    },
    {
      id: "biquge365:39884:39884/79449442",
      mediaId: "biquge365:39884",
      externalId: "39884/79449442",
      index: 1,
      title: "第一章 沈家",
    },
    {
      id: "biquge365:39884:39884/86187507",
      mediaId: "biquge365:39884",
      externalId: "39884/86187507",
      index: 2,
      title: "第两千零八十一章 苍穹之眼",
    },
  ]);
});

test("Biquge365 chapter parsing drops the site ad and keeps paragraph blocks", () => {
  const blocks = parseBiquge365ContentHtml(biquge365ChapterHtml);
  const text = blocks.map((block) => ("text" in block ? block.text : "")).join("\n");

  expect(blocks.length).toBe(7);
  expect(blocks[0]).toEqual({
    type: "text",
    text: "云雾缭绕的巍峨殿堂内，数十丈长的青色玉阶尽头处，一名金袍男子，笔直坐在一张洁白如玉的巨大椅子上。",
  });
  expect(blocks[6]).toEqual({ type: "text", text: "“轰”的一声巨响！" });
  expect(text).not.toContain("一秒记住");
  expect(text).not.toContain("biquge365.net");
});

test("Biquge365 discover maps the real home-page ranking blocks", async () => {
  const { transport, requests } = transportFor((url) =>
    url === HOME_URL ? biquge365HomeHtml : undefined,
  );
  const source = createBiquge365Source(transport);

  const popular = await source.discover("novel", "popular");
  const recommended = await source.discover("novel", "recommended");
  const updated = await source.discover("novel", "updated");

  expect(popular.items.map((item) => item.externalId)).toEqual(["406071", "58548"]);
  expect(popular.items[0].title).toBe("大爱仙尊");
  expect(popular.hasNext).toBe(false);
  expect(recommended.items.map((item) => item.externalId)).toEqual(["728181", "804132"]);
  expect(recommended.items[0].title).toBe("乐可by金银花露");
  expect(updated.items.map((item) => item.externalId)).toEqual(["387162", "677162"]);
  expect(updated.items[0].tags).toEqual([{ id: "1", name: "玄幻魔法" }]);
  expect(updated.items[0].updatedAt).toBe(Date.parse("2026-12-31T00:00:00+08:00"));
  expect(requests.map((request) => request.url)).toEqual([HOME_URL, HOME_URL, HOME_URL]);
  expect(source.id).toBe("biquge365");
  expect(source.name).toBe("笔趣阁365");
  expect(source.kinds).toEqual(["novel"]);
  expect(source.browseTabs).toEqual(["popular", "recommended", "updated"]);
  expect(source.searchOrders).toBeUndefined();
});

test("Biquge365 search posts the real form and author pages are not paginated", async () => {
  const { transport, requests } = transportFor((url) => {
    if (url === SEARCH_URL) return biquge365SearchHtml;
    if (url === "https://www.biquge365.net/author/%E5%BF%98%E8%AF%AD") {
      return biquge365AuthorHtml;
    }
    return undefined;
  });
  const source = createBiquge365Source(transport);

  const search = await source.search("novel", "凡人");
  const duplicatePage = await source.search("novel", "凡人", "2");
  const author = await source.getAuthorWorks?.("忘语");

  expect(search.items[0].title).toBe("凡人修仙：功法不对劲？这是好事啊！");
  expect(search.hasNext).toBe(false);
  expect(duplicatePage.items).toEqual([]);
  expect(duplicatePage.hasNext).toBe(false);
  expect(author?.items[0].title).toBe("星路仙踪");
  expect(requests).toEqual([
    {
      url: SEARCH_URL,
      method: "POST",
      body: "type=articlename&s=%E5%87%A1%E4%BA%BA&submit=",
    },
    {
      url: "https://www.biquge365.net/author/%E5%BF%98%E8%AF%AD",
      method: "GET",
    },
  ]);
});

test("Biquge365 detail fetches the full catalog and falls back when it fails", async () => {
  const full = transportFor((url) => {
    if (url === BOOK_URL) return biquge365DetailHtml;
    if (url === CATALOG_URL) return biquge365CatalogHtml;
    return undefined;
  });
  const source = createBiquge365Source(full.transport);
  const detail = await source.getDetail("39884");

  expect(detail.item.title).toBe("大梦主");
  expect(detail.chapters?.map((chapter) => chapter.externalId)).toEqual([
    "39884/69449442",
    "39884/79449442",
    "39884/86187507",
  ]);
  expect(full.requests.map((request) => request.url)).toEqual([BOOK_URL, CATALOG_URL]);

  const fallback = transportFor((url) => {
    if (url === BOOK_URL) return biquge365DetailHtml;
    return undefined;
  });
  const fallbackSource = createBiquge365Source(fallback.transport);
  const degraded = await fallbackSource.getDetail("39884");

  expect(degraded.chapters?.map((chapter) => chapter.externalId)).toEqual([
    "39884/76187507",
    "39884/86187507",
  ]);
  expect(fallback.requests.map((request) => request.url)).toEqual([BOOK_URL, CATALOG_URL]);
});

test("Biquge365 tag works resolves real category pages and their pagination", async () => {
  const { transport, requests } = transportFor((url) => {
    if (
      url === "https://www.biquge365.net/sort/2_1/" ||
      url === "https://www.biquge365.net/sort/2_2/"
    ) {
      return biquge365SortHtml;
    }
    return undefined;
  });
  const source = createBiquge365Source(transport);

  const byName = await source.getTagWorks?.("仙侠修真");
  const byId = await source.getTagWorks?.("2", "2");

  expect(byName?.items.map((item) => item.externalId)).toEqual(["999162", "989162"]);
  expect(byName?.items[0].tags).toEqual([{ id: "2", name: "仙侠修真" }]);
  expect(byName?.hasNext).toBe(true);
  expect(byName?.nextCursor).toBe("2");
  expect(byId?.items[0].tags).toEqual([{ id: "2", name: "仙侠修真" }]);
  expect(byId?.nextCursor).toBe("3");
  expect(requests.map((request) => request.url)).toEqual([
    "https://www.biquge365.net/sort/2_1/",
    "https://www.biquge365.net/sort/2_2/",
  ]);
});

test("Biquge365 content returns reader blocks and reports an explicit empty error", async () => {
  const { transport, requests } = transportFor((url) =>
    url === CHAPTER_URL ? biquge365ChapterHtml : undefined,
  );
  const source = createBiquge365Source(transport);

  const blocks = await source.getNovelContent?.("39884/69449442");

  expect(blocks?.length).toBe(7);
  expect(blocks?.[0]).toEqual({
    type: "text",
    text: "云雾缭绕的巍峨殿堂内，数十丈长的青色玉阶尽头处，一名金袍男子，笔直坐在一张洁白如玉的巨大椅子上。",
  });
  expect(requests.map((request) => request.url)).toEqual([CHAPTER_URL]);

  const empty = transportFor(() => "<html><body>error code: 502</body></html>");
  const emptySource = createBiquge365Source(empty.transport);
  let error: unknown;
  try {
    await emptySource.getNovelContent?.("39884/69449442");
  } catch (caught) {
    error = caught;
  }

  expect(error instanceof Error).toBe(true);
  expect((error as Error).message).toBe(NOVEL_CONTENT_EMPTY);
  expect((error as Error & { code?: string }).code).toBe(NOVEL_CONTENT_EMPTY);
});
