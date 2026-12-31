import { expect, test } from "nsh/test";
import {
  createXbiqugeInfoSource,
  parseXbiqugeInfoChaptersHtml,
  parseXbiqugeInfoContentHtml,
  parseXbiqugeInfoContentPageCount,
  parseXbiqugeInfoDetailHtml,
  parseXbiqugeInfoListHtml,
  parseXbiqugeInfoPageCount,
} from "./src/sources/novel/xbiquge_info";
import { NOVEL_CONTENT_EMPTY } from "./src/sources/types";
import type { HttpTransport } from "./src/sources/types";
import {
  xbiqugeInfoChapterPage1Html,
  xbiqugeInfoChapterPage2Html,
  xbiqugeInfoChapterPage3Html,
  xbiqugeInfoDetailHtml,
  xbiqugeInfoDetailPage2Html,
  xbiqugeInfoRankingCardHtml,
  xbiqugeInfoSearchCardHtml,
  xbiqugeInfoSearchPaginationHtml,
} from "./test/xbiquge_info.fixtures";

const FIXED_NOW = Date.parse("2026-12-31T17:00:00+08:00");
const BOOK_URL = "https://www.xbiquge.info/135/135284/";
const CHAPTER_BOOK_URL = "https://www.xbiquge.info/16/16133/";

function response(url: string, bodyText: string) {
  return { url, status: 200, headers: {}, bodyText };
}

function transportFor(bodyFor: (url: string) => string | undefined): {
  transport: HttpTransport;
  requested: string[];
} {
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
        return response(req.url, bodyText);
      },
    },
  };
}

test("XbiqugeInfo list parsing reads real search and ranking cards", () => {
  const items = parseXbiqugeInfoListHtml(
    xbiqugeInfoSearchCardHtml + xbiqugeInfoRankingCardHtml,
    FIXED_NOW,
  );

  expect(items.map((item) => item.externalId)).toEqual(["69/69063", "115/115646"]);
  expect(items[0].id).toBe("xbiquge_info:69/69063");
  expect(items[0].sourceId).toBe("xbiquge_info");
  expect(items[0].kind).toBe("novel");
  expect(items[0].title).toBe("绝世天才系统");
  expect(items[0].coverUrl).toBe("https://www.xbiquge.info/images/69/69063/69063s.jpg");
  expect(items[0].coverReferer).toBe("https://www.xbiquge.info/");
  expect(items[0].status).toBe("ongoing");
  expect(items[0].authors).toEqual([{ name: "稻草也疯狂" }]);
  expect(items[0].updatedAt).toBe(Date.parse("2026-10-14T19:57:13+08:00"));
  expect(items[1].title).toBe("成了清冷权臣的侍妾");
  expect(items[1].authors).toEqual([{ name: "草灯大人" }]);
  expect(items[1].updatedAt).toBe(Date.parse("2026-12-11T12:45:30+08:00"));
  expect(parseXbiqugeInfoPageCount(xbiqugeInfoSearchPaginationHtml)).toBe(16);
});

test("XbiqugeInfo detail parsing ignores the latest-chapter block and site promotion", () => {
  const parsed = parseXbiqugeInfoDetailHtml(xbiqugeInfoDetailHtml, "135/135284", FIXED_NOW);

  expect(parsed.pageCount).toBe(5);
  expect(parsed.item.id).toBe("xbiquge_info:135/135284");
  expect(parsed.item.title).toBe("丧尸末世：别害怕我不是什么好人");
  expect(parsed.item.coverUrl).toBe("https://www.xbiquge.info/images/135/135284/135284s.jpg");
  expect(parsed.item.status).toBe("ongoing");
  expect(parsed.item.authors).toEqual([{ name: "远眺观山" }]);
  expect(parsed.item.tags).toEqual([]);
  expect(parsed.item.updatedAt).toBe(Date.parse("2026-12-25T13:48:49+08:00"));
  expect(parsed.item.summary?.startsWith("【丧尸-系统-多女主")).toBe(true);
  expect(parsed.item.summary).not.toContain("简介：");
  expect(parsed.item.summary).not.toContain("您要是觉得");
  expect(parsed.chapters.map((chapter) => chapter.externalId)).toEqual([
    "135/135284/225746",
    "135/135284/225747",
    "135/135284/225748",
  ]);
  expect(parsed.chapters[0].title).toBe("第1章 新娘喜欢吃什么？");
});

test("XbiqugeInfo catalog pages parse in order and keep stable chapter ids", () => {
  const chapters = parseXbiqugeInfoChaptersHtml(
    xbiqugeInfoDetailPage2Html,
    "xbiquge_info:135/135284",
    "135/135284",
  );

  expect(chapters).toEqual([
    {
      id: "xbiquge_info:135/135284:135/135284/225846",
      mediaId: "xbiquge_info:135/135284",
      externalId: "135/135284/225846",
      index: 0,
      title: "第101章 气死老丈人",
    },
    {
      id: "xbiquge_info:135/135284:135/135284/225847",
      mediaId: "xbiquge_info:135/135284",
      externalId: "135/135284/225847",
      index: 1,
      title: "第102章 我要！",
    },
  ]);
  expect(parseXbiqugeInfoPageCount(xbiqugeInfoDetailPage2Html)).toBe(5);
});

test("XbiqugeInfo chapter parsing drops page labels and keeps paragraph blocks", () => {
  const blocks = parseXbiqugeInfoContentHtml(xbiqugeInfoChapterPage1Html);

  expect(blocks.length).toBe(11);
  expect(blocks[0]).toEqual({
    type: "text",
    text: "随即，仿佛后腰处长出双翼的金木研，即刻握紧拳头的，依靠意念来驱使起手指上的蜈蚣戒指。",
  });
  expect(blocks[10]).toEqual({
    type: "text",
    text: "“我能力有限，容我先看看韩道友的玄级灵器，再决定接不接吧！”陆梓嘉指了指青衣护卫捧着的长盒道。",
  });
  expect(blocks.map((block) => ("text" in block ? block.text : "")).join("\n")).not.toContain(
    "第(1/3)页",
  );
  expect(parseXbiqugeInfoContentPageCount(xbiqugeInfoChapterPage1Html)).toBe(3);
});

test("XbiqugeInfo adapter requests real browse, search, and author urls", async () => {
  const { transport, requested } = transportFor((url) => {
    if (url.includes("/search.php")) {
      return xbiqugeInfoSearchCardHtml + xbiqugeInfoSearchPaginationHtml;
    }
    return xbiqugeInfoRankingCardHtml + xbiqugeInfoSearchPaginationHtml;
  });
  const source = createXbiqugeInfoSource(transport);

  const popular = await source.discover("novel", "popular");
  const weekly = await source.discover("novel", "weekly", "2");
  const updated = await source.discover("novel", "updated", "2");
  const search = await source.search("novel", "天才", "2");
  const author = await source.getAuthorWorks?.("区越", "2");

  expect(popular.items[0].externalId).toBe("115/115646");
  expect(popular.hasNext).toBe(true);
  expect(popular.nextCursor).toBe("2");
  expect(weekly.nextCursor).toBe("3");
  expect(updated.nextCursor).toBe("3");
  expect(search.items[0].title).toBe("绝世天才系统");
  expect(search.nextCursor).toBe("3");
  expect(author?.items[0].title).toBe("绝世天才系统");
  expect(requested).toEqual([
    "https://www.xbiquge.info/top/all_0_1.html",
    "https://www.xbiquge.info/top/week_0_2.html",
    "https://www.xbiquge.info/lastupdate/2.html",
    "https://www.xbiquge.info/search.php?q=%E5%A4%A9%E6%89%8D&p=2",
    "https://www.xbiquge.info/search.php?q=%E5%8C%BA%E8%B6%8A&p=2",
  ]);
  expect(source.id).toBe("xbiquge_info");
  expect(source.name).toBe("新笔趣阁");
  expect(source.kinds).toEqual(["novel"]);
  expect(source.browseTabs).toEqual(["popular", "weekly", "updated"]);
  expect(source.searchOrders).toBeUndefined();
});

test("XbiqugeInfo detail fetches every catalog page and deduplicates chapters", async () => {
  const { transport, requested } = transportFor((url) => {
    if (url.endsWith("/135/135284/")) return xbiqugeInfoDetailHtml;
    if (
      url.endsWith("/index_2.html") ||
      url.endsWith("/index_3.html") ||
      url.endsWith("/index_4.html") ||
      url.endsWith("/index_5.html")
    ) {
      return xbiqugeInfoDetailPage2Html;
    }
    return undefined;
  });
  const source = createXbiqugeInfoSource(transport);

  const detail = await source.getDetail("135/135284");

  expect(detail.item.title).toBe("丧尸末世：别害怕我不是什么好人");
  expect(detail.chapters?.map((chapter) => chapter.externalId)).toEqual([
    "135/135284/225746",
    "135/135284/225747",
    "135/135284/225748",
    "135/135284/225846",
    "135/135284/225847",
  ]);
  expect(detail.chapters?.map((chapter) => chapter.index)).toEqual([0, 1, 2, 3, 4]);
  expect(requested).toEqual([
    BOOK_URL,
    "https://www.xbiquge.info/135/135284/index_2.html",
    "https://www.xbiquge.info/135/135284/index_3.html",
    "https://www.xbiquge.info/135/135284/index_4.html",
    "https://www.xbiquge.info/135/135284/index_5.html",
  ]);
});

test("XbiqugeInfo detail keeps first-page chapters when a later catalog page fails", async () => {
  const { transport } = transportFor((url) =>
    url.endsWith("/index_2.html") ? undefined : xbiqugeInfoDetailHtml,
  );
  const source = createXbiqugeInfoSource(transport);

  const detail = await source.getDetail("135/135284");

  expect(detail.chapters?.map((chapter) => chapter.externalId)).toEqual([
    "135/135284/225746",
    "135/135284/225747",
    "135/135284/225748",
  ]);
});

test("XbiqugeInfo content joins all internal chapter pages", async () => {
  const { transport, requested } = transportFor((url) => {
    if (url === `${CHAPTER_BOOK_URL}79546.html`) return xbiqugeInfoChapterPage1Html;
    if (url === `${CHAPTER_BOOK_URL}79546_2.html`) return xbiqugeInfoChapterPage2Html;
    if (url === `${CHAPTER_BOOK_URL}79546_3.html`) return xbiqugeInfoChapterPage3Html;
    return undefined;
  });
  const source = createXbiqugeInfoSource(transport);

  const blocks = await source.getNovelContent?.("16/16133/79546");
  const text = blocks?.map((block) => ("text" in block ? block.text : "")).join("\n") ?? "";

  expect(blocks?.length).toBe(29);
  expect(blocks?.[0]).toEqual({
    type: "text",
    text: "随即，仿佛后腰处长出双翼的金木研，即刻握紧拳头的，依靠意念来驱使起手指上的蜈蚣戒指。",
  });
  expect(blocks?.[28]).toEqual({
    type: "text",
    text: "“你没回来之前，我是不会回学校的，我要等着你回来！”夏雨柔坚定的说道。",
  });
  expect(text).not.toContain("第(1/3)页");
  expect(text).not.toContain("第(2/3)页");
  expect(text).not.toContain("第(3/3)页");
  expect(requested).toEqual([
    `${CHAPTER_BOOK_URL}79546.html`,
    `${CHAPTER_BOOK_URL}79546_2.html`,
    `${CHAPTER_BOOK_URL}79546_3.html`,
  ]);
});

test("XbiqugeInfo content reports an explicit error when the chapter has no article", async () => {
  const { transport } = transportFor(() => "<html><body>error code: 502</body></html>");
  const source = createXbiqugeInfoSource(transport);
  let error: unknown;

  try {
    await source.getNovelContent?.("16/16133/79546");
  } catch (caught) {
    error = caught;
  }

  expect(error instanceof Error).toBe(true);
  expect((error as Error).message).toBe(NOVEL_CONTENT_EMPTY);
  expect((error as Error & { code?: string }).code).toBe(NOVEL_CONTENT_EMPTY);
});
