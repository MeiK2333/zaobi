import { expect, test } from "nsh/test";
import {
  createDushu96Source,
  parseDushu96ContentHtml,
  parseDushu96DetailHtml,
  parseDushu96PageCount,
  parseDushu96RankCardsHtml,
  parseDushu96TagCardsHtml,
} from "./src/sources/novel/dushu96";
import { NOVEL_CONTENT_EMPTY } from "./src/sources/types";
import type { HttpTransport } from "./src/sources/types";
import {
  dushu96AuthorPageHtml,
  dushu96ChallengeHtml,
  dushu96ChapterHtml,
  dushu96DetailHtml,
  dushu96DuplicateChaptersHtml,
  dushu96PromoOnlyChapterHtml,
  dushu96RankCardHtml,
  dushu96SearchCardHtml,
  dushu96SearchPage1Html,
  dushu96SearchPage2Html,
  dushu96SmallBookDetailHtml,
  dushu96TagCardHtml,
  dushu96TagPage1Html,
  dushu96TagPage2Html,
} from "./test/dushu96.fixtures";

const FIXED_NOW = Date.parse("2026-12-31T17:00:00+08:00");

function response(url: string, bodyText: string, status = 200) {
  return { url, status, headers: {}, bodyText };
}

function transportFor(
  bodyFor: (url: string) => string | undefined,
  finalUrlFor?: (url: string) => string | undefined,
): { transport: HttpTransport; requested: string[] } {
  const requested: string[] = [];
  return {
    requested,
    transport: {
      async fetch(req) {
        requested.push(req.url);
        const bodyText = bodyFor(req.url);
        if (bodyText === undefined) {
          return { url: req.url, status: 404, headers: {}, bodyText: "" };
        }
        return response(finalUrlFor?.(req.url) ?? req.url, bodyText);
      },
    },
  };
}

test("Dushu96 ranking cards map real metadata, authors, and tags", () => {
  const items = parseDushu96RankCardsHtml(dushu96RankCardHtml, FIXED_NOW);

  expect(items.length).toBe(1);
  expect(items[0].id).toBe("dushu96:11562");
  expect(items[0].sourceId).toBe("dushu96");
  expect(items[0].kind).toBe("novel");
  expect(items[0].title).toBe("超神机械师");
  expect(items[0].coverUrl).toBe(
    "https://cdn.96dushu.com/files/article/image/11/11562/11562s.jpg",
  );
  expect(items[0].coverReferer).toBe("https://www.96dushu.com/");
  expect(items[0].authors).toEqual([{ id: "6b2Q5L2p55Sy", name: "齐佩甲" }]);
  expect(items[0].tags).toEqual([
    { id: "630", name: "游戏" },
    { id: "245", name: "异界" },
  ]);
  expect(items[0].status).toBe("completed");
  expect(items[0].summary?.startsWith("韩萧，《星海》骨灰级代练")).toBe(true);
  expect(items[0].updatedAt).toBe(FIXED_NOW);
});

test("Dushu96 tag and search cards parse author links, plain authors, and highlighted titles", () => {
  const items = parseDushu96TagCardsHtml(
    dushu96TagCardHtml + dushu96SearchCardHtml,
    FIXED_NOW,
  );

  expect(items.map((item) => item.externalId)).toEqual(["100672", "145007"]);
  expect(items[0].title).toBe("仙路烟尘");
  expect(items[0].authors).toEqual([{ id: "566h5bmz5r2u", name: "管平潮" }]);
  expect(items[0].status).toBe("completed");
  expect(items[0].updatedAt).toBe(Date.parse("2026-10-20T00:00:00+08:00"));
  expect(items[0].summary?.startsWith("仗剑从云")).toBe(true);
  expect(items[1].title).toBe("仙路");
  expect(items[1].authors).toEqual([{ name: "野马" }]);
  expect(items[1].status).toBe("ongoing");
  expect(items[1].updatedAt).toBe(Date.parse("2024-12-16T00:00:00+08:00"));
});

test("Dushu96 detail reads metadata, tags, and the embedded full catalog", () => {
  const parsed = parseDushu96DetailHtml(dushu96DetailHtml, "100672", FIXED_NOW);

  expect(parsed.item.id).toBe("dushu96:100672");
  expect(parsed.item.title).toBe("仙路烟尘");
  expect(parsed.item.authors).toEqual([{ id: "566h5bmz5r2u", name: "管平潮" }]);
  expect(parsed.item.tags).toEqual([{ id: "143", name: "青梅竹马" }]);
  expect(parsed.item.coverUrl).toBe(
    "https://cdn.96dushu.com/files/article/image/100/100672/100672s.jpg",
  );
  expect(parsed.item.status).toBe("completed");
  expect(parsed.item.updatedAt).toBe(Date.parse("2026-10-20T00:00:00+08:00"));
  expect(parsed.item.summary?.startsWith("仗剑从云")).toBe(true);
  expect(parsed.item.summary).not.toContain("问题反馈");
  expect(parsed.chapters.map((chapter) => chapter.externalId)).toEqual([
    "100672/47706200",
    "100672/47706239",
    "100672/47706243",
  ]);
  expect(parsed.chapters.map((chapter) => chapter.index)).toEqual([0, 1, 2]);
  expect(parsed.chapters[0].id).toBe("dushu96:100672:100672/47706200");
  expect(parsed.chapters[0].title).toBe("第1章 当时年少青衫薄");
});

test("Dushu96 detail falls back to the static catalog for small books", () => {
  const parsed = parseDushu96DetailHtml(
    dushu96SmallBookDetailHtml,
    "572704",
    FIXED_NOW,
  );

  expect(parsed.item.title).toBe("你有没有被女孩子亲过？");
  expect(parsed.item.authors).toEqual([
    { id: "5Lq655Sf5p6c5a6e", name: "人生果实" },
  ]);
  expect(parsed.item.status).toBe("completed");
  expect(parsed.item.updatedAt).toBe(
    Date.parse("2026-12-31T00:00:00+08:00"),
  );
  expect(parsed.chapters.map((chapter) => chapter.externalId)).toEqual([
    "572704/264590506",
    "572704/264590507",
    "572704/264590508",
  ]);
  expect(parsed.chapters.map((chapter) => chapter.index)).toEqual([0, 1, 2]);
});

test("Dushu96 catalog deduplicates repeated chapters and keeps the first order", () => {
  const parsed = parseDushu96DetailHtml(
    dushu96DuplicateChaptersHtml,
    "100672",
    FIXED_NOW,
  );

  expect(parsed.chapters.map((chapter) => chapter.externalId)).toEqual([
    "100672/47706200",
    "100672/47706239",
    "100672/47706243",
  ]);
  expect(parsed.chapters.map((chapter) => chapter.index)).toEqual([0, 1, 2]);
});

test("Dushu96 chapter parser keeps paragraphs and drops page labels, scripts, and site hints", () => {
  const blocks = parseDushu96ContentHtml(dushu96ChapterHtml);

  expect(blocks).toEqual([
    { type: "text", text: "不求大道出迷途，纵负贤才岂丈夫。" },
    { type: "text", text: "百岁光阴石火烁，一生身世水泡浮。" },
    { type: "text", text: "——《悟真篇》" },
    { type: "text", text: "“恳请仙长收录小子暂列门墙则个！”" },
    { type: "text", text: "“阁下尘缘未了，与仙道无缘。请回吧！”" },
  ]);
  expect(
    blocks.map((block) => ("text" in block ? block.text : "")).join("\n"),
  ).not.toContain("第(1/2)页");
  expect(
    blocks.map((block) => ("text" in block ? block.text : "")).join("\n"),
  ).not.toContain("advertise");
  expect(
    blocks.map((block) => ("text" in block ? block.text : "")).join("\n"),
  ).not.toContain("96读书网");
  expect(parseDushu96ContentHtml(dushu96PromoOnlyChapterHtml)).toEqual([]);
});

test("Dushu96 pagination labels expose the real page count", () => {
  expect(parseDushu96PageCount(dushu96SearchPage1Html)).toBe(2);
  expect(parseDushu96PageCount(dushu96TagPage2Html)).toBe(3);
  expect(parseDushu96PageCount(dushu96RankCardHtml)).toBe(undefined);
});

test("Dushu96 adapter requests real ranking, search, author, and tag pages with cursors", async () => {
  const { transport, requested } = transportFor((url) => {
    if (url.endsWith("/paihang/reping/")) return dushu96RankCardHtml;
    if (url.endsWith("/paihang/pingfen/")) return dushu96RankCardHtml;
    if (url.includes("/modules/article/search.php") && url.endsWith("page=1")) {
      return dushu96SearchPage1Html;
    }
    if (url.includes("/modules/article/search.php") && url.endsWith("page=2")) {
      return dushu96SearchPage2Html;
    }
    if (url.endsWith("/author/5aSp6JqV5Zyf6LGG/")) return dushu96AuthorPageHtml;
    if (url.endsWith("/tag/143/")) return dushu96TagPage1Html;
    if (url.endsWith("/tag/143/2.html")) return dushu96TagPage2Html;
    return undefined;
  });
  const source = createDushu96Source(transport);

  const popular = await source.discover("novel", "popular");
  const recommended = await source.discover("novel", "recommended");
  const searchPage1 = await source.search("novel", "仙路");
  const searchPage2 = await source.search("novel", "仙路", "2");
  const author = await source.getAuthorWorks?.("5aSp6JqV5Zyf6LGG");
  const tagPage1 = await source.getTagWorks?.("143");
  const tagPage2 = await source.getTagWorks?.("143", "2");

  expect(popular.items[0].title).toBe("超神机械师");
  expect(popular.hasNext).toBe(false);
  expect(recommended.items[0].externalId).toBe("11562");
  expect(recommended.hasNext).toBe(false);
  expect(searchPage1.items[0].title).toBe("仙路");
  expect(searchPage1.hasNext).toBe(true);
  expect(searchPage1.nextCursor).toBe("2");
  expect(searchPage2.items[0].externalId).toBe("145007");
  expect(searchPage2.hasNext).toBe(false);
  expect(searchPage2.nextCursor).toBe(undefined);
  expect(author?.items[0].externalId).toBe("11967");
  expect(author?.items[0].authors).toEqual([{ name: "天蚕土豆" }]);
  expect(author?.hasNext).toBe(false);
  expect(tagPage1?.items[0].externalId).toBe("100672");
  expect(tagPage1?.hasNext).toBe(true);
  expect(tagPage1?.nextCursor).toBe("2");
  expect(tagPage2?.hasNext).toBe(true);
  expect(tagPage2?.nextCursor).toBe("3");
  expect(source.browseTabs).toEqual(["popular", "recommended"]);
  expect(source.searchOrders).toBe(undefined);
  expect(requested).toEqual([
    "https://www.96dushu.com/paihang/reping/",
    "https://www.96dushu.com/paihang/pingfen/",
    "https://www.96dushu.com/modules/article/search.php?searchkey=%E4%BB%99%E8%B7%AF&searchtype=keywords&page=1",
    "https://www.96dushu.com/modules/article/search.php?searchkey=%E4%BB%99%E8%B7%AF&searchtype=keywords&page=2",
    "https://www.96dushu.com/author/5aSp6JqV5Zyf6LGG/",
    "https://www.96dushu.com/tag/143/",
    "https://www.96dushu.com/tag/143/2.html",
  ]);
});

test("Dushu96 search follows an exact-match redirect to the book page", async () => {
  const { transport } = transportFor(
    () => dushu96DetailHtml,
    (url) =>
      url.includes("/modules/article/search.php")
        ? "https://www.96dushu.com/book/100672/"
        : url,
  );
  const source = createDushu96Source(transport);

  const result = await source.search("novel", "仙路烟尘");

  expect(result.items.map((item) => item.externalId)).toEqual(["100672"]);
  expect(result.items[0].title).toBe("仙路烟尘");
  expect(result.hasNext).toBe(false);
});

test("Dushu96 authors without a dedicated page fall back to keyword search", async () => {
  const { transport, requested } = transportFor((url) => {
    if (url.includes("/modules/article/search.php")) return dushu96SearchPage1Html;
    return undefined;
  });
  const source = createDushu96Source(transport);

  const result = await source.getAuthorWorks?.("佚名");

  expect(result?.items[0]?.externalId).toBe("145007");
  expect(result?.hasNext).toBe(true);
  expect(result?.nextCursor).toBe("2");
  expect(requested).toEqual([
    "https://www.96dushu.com/author/%E4%BD%9A%E5%90%8D/",
    "https://www.96dushu.com/modules/article/search.php?searchkey=%E4%BD%9A%E5%90%8D&searchtype=keywords&page=1",
  ]);
});

test("Dushu96 detail and chapter requests use stable ids and return reader blocks", async () => {
  const { transport, requested } = transportFor((url) => {
    if (url.endsWith("/book/100672/")) return dushu96DetailHtml;
    if (url.endsWith("/book/100672/47706200.html")) return dushu96ChapterHtml;
    return undefined;
  });
  const source = createDushu96Source(transport);

  const detail = await source.getDetail("100672");
  const blocks = await source.getNovelContent?.("100672/47706200");

  expect(detail.item.title).toBe("仙路烟尘");
  expect(detail.chapters?.length).toBe(3);
  expect(blocks?.length).toBe(5);
  expect(requested).toEqual([
    "https://www.96dushu.com/book/100672/",
    "https://www.96dushu.com/book/100672/47706200.html",
  ]);
});

test("Dushu96 reports NOVEL_CONTENT_EMPTY with a stable code", async () => {
  const { transport } = transportFor(() => dushu96PromoOnlyChapterHtml);
  const source = createDushu96Source(transport);
  let error: unknown;

  try {
    await source.getNovelContent?.("100672/47706200");
  } catch (caught) {
    error = caught;
  }

  expect(error instanceof Error).toBe(true);
  expect((error as Error).message).toBe(NOVEL_CONTENT_EMPTY);
  expect((error as Error & { code?: string }).code).toBe(NOVEL_CONTENT_EMPTY);
});

test("Dushu96 retries an anti-bot challenge once, then uses the healthy response", async () => {
  let calls = 0;
  const requested: string[] = [];
  const transport: HttpTransport = {
    async fetch(req) {
      requested.push(req.url);
      calls++;
      if (calls === 1) {
        return response(req.url, dushu96ChallengeHtml, 403);
      }
      return response(req.url, dushu96RankCardHtml);
    },
  };
  const source = createDushu96Source(transport);

  const result = await source.discover("novel", "popular");

  expect(result.items.length).toBe(1);
  expect(result.items[0].title).toBe("超神机械师");
  expect(requested.length).toBe(2);
});

test("Dushu96 fails after a second anti-bot challenge without making a third request", async () => {
  let calls = 0;
  const transport: HttpTransport = {
    async fetch(req) {
      calls++;
      return response(req.url, dushu96ChallengeHtml, 403);
    },
  };
  const source = createDushu96Source(transport);
  let error: unknown;

  try {
    await source.discover("novel", "popular");
  } catch (caught) {
    error = caught;
  }

  expect(error instanceof Error).toBe(true);
  expect((error as Error).message).toContain("challenge");
  expect(calls).toBe(2);
});

test("Dushu96 search with an empty query does not issue a request", async () => {
  const { transport, requested } = transportFor(() => undefined);
  const source = createDushu96Source(transport);

  const result = await source.search("novel", "   ");

  expect(result.items).toEqual([]);
  expect(result.hasNext).toBe(false);
  expect(requested).toEqual([]);
});
