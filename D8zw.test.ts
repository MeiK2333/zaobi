import { expect, test } from "nsh/test";
import {
  createD8zwSource,
  parseD8zwChaptersHtml,
  parseD8zwContentHtml,
  parseD8zwDetailHtml,
  parseD8zwListHtml,
  parseD8zwPageCount,
} from "./src/sources/novel/d8zw";
import { getSource } from "./src/sources/registry";
import { NOVEL_CONTENT_EMPTY } from "./src/sources/types";
import type { HttpTransport } from "./src/sources/types";
import {
  d8zwChapterPage1Html,
  d8zwChapterPage2Html,
  d8zwChapterPage3Html,
  d8zwDetailHtml,
  d8zwDetailPage2Html,
  d8zwRankingCardHtml,
  d8zwSearchCardHtml,
  d8zwSearchPaginationHtml,
} from "./test/d8zw.fixtures";

const FIXED_NOW = Date.parse("2026-12-31T17:00:00+08:00");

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

test("D8zw list parsing reads real ranking and search cards", () => {
  const items = parseD8zwListHtml(d8zwSearchCardHtml + d8zwRankingCardHtml, FIXED_NOW);

  expect(items.map((item) => item.externalId)).toEqual(["74/74636", "128/128226"]);
  expect(items[0].id).toBe("d8zw:74/74636");
  expect(items[0].sourceId).toBe("d8zw");
  expect(items[0].kind).toBe("novel");
  expect(items[0].title).toBe("天才猎妖师");
  expect(items[0].coverUrl).toBe("https://www.d8zw.com/images/74/74636/74636s.jpg");
  expect(items[0].status).toBe("completed");
  expect(items[0].authors).toEqual([{ name: "区越" }]);
  expect(items[0].updatedAt).toBe(Date.parse("2026-10-17T23:01:33+08:00"));
  expect(items[1].title).toBe("新聘");
  expect(items[1].authors).toEqual([{ name: "榆莳" }]);
  expect(items[1].status).toBe("ongoing");
  expect(items[1].updatedAt).toBe(Date.parse("2026-05-31T02:43:34+08:00"));
  expect(parseD8zwPageCount(d8zwSearchPaginationHtml)).toBe(16);
});

test("D8zw detail parsing keeps only the catalog page and strips site promotions", () => {
  const parsed = parseD8zwDetailHtml(d8zwDetailHtml, "0/112", FIXED_NOW);

  expect(parsed.pageCount).toBe(6);
  expect(parsed.item.id).toBe("d8zw:0/112");
  expect(parsed.item.title).toBe("天才俱乐部");
  expect(parsed.item.coverUrl).toBe("https://www.d8zw.com/images/0/112/112s.jpg");
  expect(parsed.item.status).toBe("ongoing");
  expect(parsed.item.authors).toEqual([{ name: "城城与蝉" }]);
  expect(parsed.item.updatedAt).toBe(Date.parse("2025-11-23T19:46:39+08:00"));
  expect(parsed.item.summary?.startsWith("“从出生开始")).toBe(true);
  expect(parsed.item.summary).not.toContain("简介：");
  expect(parsed.item.summary).not.toContain("您要是觉得");
  expect(parsed.chapters.map((chapter) => chapter.externalId)).toEqual(["0/112/138573"]);
  expect(parsed.chapters[0].title).toBe("第1章 开场");
});

test("D8zw catalog pages parse in order and keep stable chapter ids", () => {
  const chapters = parseD8zwChaptersHtml(d8zwDetailPage2Html, "d8zw:0/112", "0/112");

  expect(chapters).toEqual([
    {
      id: "d8zw:0/112:0/112/138675",
      mediaId: "d8zw:0/112",
      externalId: "0/112/138675",
      index: 0,
      title: "第101章 起点（求月票~）",
    },
    {
      id: "d8zw:0/112:0/112/138676",
      mediaId: "d8zw:0/112",
      externalId: "0/112/138676",
      index: 1,
      title: "第102章 忧伤的伟人",
    },
  ]);
  expect(parseD8zwPageCount(d8zwDetailPage2Html)).toBe(6);
});

test("D8zw chapter parsing drops page labels and keeps paragraph blocks", () => {
  const blocks = parseD8zwContentHtml(d8zwChapterPage1Html);

  expect(blocks).toEqual([
    { type: "text", text: "不过，若是以后遇到里头没有收录的灵符，她倒是可以用这个法子。" },
    {
      type: "text",
      text: "“怎么你也愿意有人分享里面的奇珍异宝，无上天功了？”老爷子问道。",
    },
  ]);
  expect(blocks.map((block) => ("text" in block ? block.text : "")).join("\n")).not.toContain(
    "第(1/3)页",
  );
});

test("D8zw adapter requests real browse, search, and author urls", async () => {
  const { transport, requested } = transportFor((url) => {
    if (url.includes("/search.php")) {
      return d8zwSearchCardHtml + d8zwSearchPaginationHtml;
    }
    return d8zwRankingCardHtml + d8zwSearchPaginationHtml;
  });
  const source = createD8zwSource(transport);

  const popular = await source.discover("novel", "popular");
  const updated = await source.discover("novel", "updated", "2");
  const search = await source.search("novel", "天才", "2");
  const author = await source.getAuthorWorks?.("区越", "2");

  expect(popular.items[0].externalId).toBe("128/128226");
  expect(popular.hasNext).toBe(true);
  expect(popular.nextCursor).toBe("2");
  expect(updated.nextCursor).toBe("3");
  expect(search.items[0].title).toBe("天才猎妖师");
  expect(search.nextCursor).toBe("3");
  expect(author?.items[0].title).toBe("天才猎妖师");
  expect(requested).toEqual([
    "https://www.d8zw.com/top/all_0_1.html",
    "https://www.d8zw.com/lastupdate/2.html",
    "https://www.d8zw.com/search.php?q=%E5%A4%A9%E6%89%8D&p=2",
    "https://www.d8zw.com/search.php?q=%E5%8C%BA%E8%B6%8A&p=2",
  ]);
  expect(source.browseTabs).toEqual(["popular", "updated"]);
});

test("D8zw is registered as a built-in novel source", () => {
  const source = getSource("d8zw");

  expect(source?.name).toBe("第八中文网");
  expect(source?.kinds).toEqual(["novel"]);
  expect(source?.browseTabs).toEqual(["popular", "updated"]);
});

test("D8zw detail fetches every catalog page and deduplicates chapters", async () => {
  const { transport, requested } = transportFor((url) =>
    url.endsWith("/index_2.html") ||
    url.endsWith("/index_3.html") ||
    url.endsWith("/index_4.html") ||
    url.endsWith("/index_5.html") ||
    url.endsWith("/index_6.html")
      ? d8zwDetailPage2Html
      : d8zwDetailHtml,
  );
  const source = createD8zwSource(transport);

  const detail = await source.getDetail("0/112");

  expect(detail.item.title).toBe("天才俱乐部");
  expect(detail.chapters?.map((chapter) => chapter.externalId)).toEqual([
    "0/112/138573",
    "0/112/138675",
    "0/112/138676",
  ]);
  expect(detail.chapters?.map((chapter) => chapter.index)).toEqual([0, 1, 2]);
  expect(requested).toEqual([
    "https://www.d8zw.com/0/112/",
    "https://www.d8zw.com/0/112/index_2.html",
    "https://www.d8zw.com/0/112/index_3.html",
    "https://www.d8zw.com/0/112/index_4.html",
    "https://www.d8zw.com/0/112/index_5.html",
    "https://www.d8zw.com/0/112/index_6.html",
  ]);
});

test("D8zw detail keeps first-page chapters when a later catalog page fails", async () => {
  const { transport } = transportFor((url) =>
    url.endsWith("/index_2.html") ? undefined : d8zwDetailHtml,
  );
  const source = createD8zwSource(transport);

  const detail = await source.getDetail("0/112");

  expect(detail.chapters?.map((chapter) => chapter.externalId)).toEqual(["0/112/138573"]);
});

test("D8zw content joins all internal chapter pages", async () => {
  const { transport, requested } = transportFor((url) => {
    if (url.endsWith("1650655.html")) return d8zwChapterPage1Html;
    if (url.endsWith("1650655_2.html")) return d8zwChapterPage2Html;
    if (url.endsWith("1650655_3.html")) return d8zwChapterPage3Html;
    return undefined;
  });
  const source = createD8zwSource(transport);

  const blocks = await source.getNovelContent?.("0/112/1650655");

  expect(blocks).toEqual([
    { type: "text", text: "不过，若是以后遇到里头没有收录的灵符，她倒是可以用这个法子。" },
    {
      type: "text",
      text: "“怎么你也愿意有人分享里面的奇珍异宝，无上天功了？”老爷子问道。",
    },
    {
      type: "text",
      text: "“缘分？该不会是买了我的升仙丸跑肚拉稀过来寻仇的吧？”年轻吕纯嘟囔道。",
    },
    { type: "text", text: "“不许腹议首长。”狗狗正色道，人立而起，竭力现出首长的风范。" },
  ]);
  expect(requested).toEqual([
    "https://www.d8zw.com/0/112/1650655.html",
    "https://www.d8zw.com/0/112/1650655_2.html",
    "https://www.d8zw.com/0/112/1650655_3.html",
  ]);
});

test("D8zw content reports an explicit error when the chapter has no article", async () => {
  const { transport } = transportFor(() => "<html><body>error code: 502</body></html>");
  const source = createD8zwSource(transport);
  let error: unknown;

  try {
    await source.getNovelContent?.("0/112/138573");
  } catch (caught) {
    error = caught;
  }

  expect(error instanceof Error).toBe(true);
  expect((error as Error).message).toBe(NOVEL_CONTENT_EMPTY);
});
