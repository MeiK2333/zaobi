import { expect, test } from "nsh/test";
import {
  createDingdianXiaoshuoSource,
  encodeDingdianSearchKeyword,
  parseDingdianChaptersHtml,
  parseDingdianContentHtml,
  parseDingdianDetailHtml,
  parseDingdianListHtml,
  parseDingdianPageCount,
  parseDingdianSearchResponse,
} from "./src/sources/novel/dingdian_xiaoshuo";
import { NOVEL_CONTENT_EMPTY } from "./src/sources/types";
import type { HttpTransport } from "./src/sources/types";
import {
  dingdianCatalogHtml,
  dingdianCategoryHtml,
  dingdianChapterHtml,
  dingdianDetailHtml,
  dingdianHomeHtml,
  dingdianSearchCardsHtml,
  dingdianSearchEmptyHtml,
  dingdianSearchJsonp,
} from "./test/dingdian_xiaoshuo.fixtures";

const FIXED_NOW = Date.parse("2026-12-31T17:00:00+08:00");

function response(url: string, bodyText: string, status = 200) {
  return { url, status, headers: {}, bodyText };
}

function transportFor(
  bodyFor: (url: string) => string | undefined,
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
        return response(req.url, bodyText);
      },
    },
  };
}

function searchUrl(keyword: string): string {
  return (
    `https://www.dingdian-xiaoshuo.com/?c=book&a=search.json2&callback=search` +
    `&keywords=${encodeURIComponent(keyword)}` +
    `&b=${encodeURIComponent(encodeDingdianSearchKeyword(keyword))}`
  );
}

test("Dingdian homepage parsing reads featured and list cards in order", () => {
  const items = parseDingdianListHtml(dingdianHomeHtml, FIXED_NOW);

  expect(items.map((item) => item.externalId)).toEqual([
    "diyishunv",
    "houmenjiao",
    "shenyiwangfeihaotaoqi",
    "quannenbaobiao",
    "xiedidenulifei",
    "xinghedadi",
    "jipintaiziye",
    "quancai",
    "guanchangxinxiu",
    "jipintianwang",
    "chaojisouguiyi",
    "hunshixiaonongmin",
  ]);
  expect(items[0].id).toBe("dingdian_xiaoshuo:diyishunv");
  expect(items[0].sourceId).toBe("dingdian_xiaoshuo");
  expect(items[0].kind).toBe("novel");
  expect(items[0].title).toBe("第一庶女");
  expect(items[0].coverUrl).toBe(
    "https://img.c0m.io/quanben5.com/upload/book_images/14/13071.jpg",
  );
  expect(items[0].coverReferer).toBe("https://www.dingdian-xiaoshuo.com/");
  expect(items[0].authors).toEqual([{ name: "爱心果冻" }]);
  expect(items[0].tags).toEqual([{ id: "1", name: "玄幻" }]);
  expect(items[0].summary?.startsWith("南宫世家庶出七小姐")).toBe(true);
  expect(items[0].status).toBe("unknown");
  expect(items[0].updatedAt).toBe(FIXED_NOW);

  expect(items[1].title).toBe("侯门娇");
  expect(items[1].coverUrl).toBe("");
  expect(items[1].authors).toEqual([{ name: "一个女人" }]);
  expect(items[1].tags).toEqual([{ id: "1", name: "玄幻" }]);

  expect(items[6].title).toBe("极品太子爷");
  expect(items[6].tags).toEqual([{ id: "2", name: "都市" }]);
  expect(parseDingdianListHtml(dingdianHomeHtml + dingdianHomeHtml, FIXED_NOW)).toHaveLength(
    12,
  );
});

test("Dingdian category cards carry the breadcrumb category and real page count", () => {
  const items = parseDingdianListHtml(dingdianCategoryHtml, FIXED_NOW);

  expect(items.map((item) => item.externalId)).toEqual([
    "jueshishentong",
    "wushimanhuang",
  ]);
  expect(items[0].title).toBe("绝世神通");
  expect(items[0].authors).toEqual([{ name: "独孤小杜" }]);
  expect(items[0].tags).toEqual([{ id: "1", name: "玄幻" }]);
  expect(items[0].summary?.startsWith("星空万千")).toBe(true);
  expect(parseDingdianPageCount(dingdianCategoryHtml)).toBe(27483);
});

test("Dingdian search JSONP strips highlight tags and keeps result order", () => {
  const items = parseDingdianSearchResponse(
    dingdianSearchJsonp(dingdianSearchCardsHtml),
    FIXED_NOW,
  );

  expect(items.map((item) => item.externalId)).toEqual([
    "diyishunv",
    "fenghuangdou-diyishunv",
  ]);
  expect(items[0].title).toBe("第一庶女");
  expect(items[0].authors).toEqual([{ name: "爱心果冻" }]);
  expect(items[0].coverUrl).toBe(
    "https://img.c0m.io/quanben5.com/upload/book_images/14/13071.jpg",
  );
  expect(items[0].tags).toEqual([]);
  expect(items[1].title).toBe("凤凰斗：第一庶女");
  expect(
    parseDingdianSearchResponse(
      dingdianSearchJsonp(dingdianSearchCardsHtml + dingdianSearchCardsHtml),
      FIXED_NOW,
    ),
  ).toHaveLength(2);
  expect(
    parseDingdianSearchResponse(dingdianSearchJsonp(dingdianSearchEmptyHtml), FIXED_NOW),
  ).toEqual([]);
});

test("Dingdian search rejects a non-JSONP response instead of inventing results", () => {
  let error: unknown;

  try {
    parseDingdianSearchResponse("<html><body>blocked</body></html>", FIXED_NOW);
  } catch (caught) {
    error = caught;
  }

  expect(error instanceof Error).toBe(true);
  expect((error as Error).message).toBe("Unexpected dingdian search response");
});

test("Dingdian search keyword obfuscation matches the site's substitution alphabet", () => {
  expect(encodeDingdianSearchKeyword("a")).toBe("KQK");
  expect(encodeDingdianSearchKeyword("A")).toBe("KOK");
  expect(encodeDingdianSearchKeyword("第")).toBe(
    "K%KKrKK1KK%KKOKK5KK%KKOKK5K",
  );
});

test("Dingdian adapter requests the homepage, JSONP search, and category pages", async () => {
  const { transport, requested } = transportFor((url) => {
    if (url === "https://www.dingdian-xiaoshuo.com/") return dingdianHomeHtml;
    if (url.includes("search.json2")) {
      return dingdianSearchJsonp(dingdianSearchCardsHtml);
    }
    if (url.includes("/category/")) return dingdianCategoryHtml;
    return undefined;
  });
  const source = createDingdianXiaoshuoSource(transport);

  const popular = await source.discover("novel", "popular");
  const search = await source.search("novel", "第一庶女");
  const author = await source.getAuthorWorks?.("爱心果冻");
  const category = await source.getTagWorks?.("1", "2");

  expect(popular.items).toHaveLength(12);
  expect(popular.hasNext).toBe(false);
  expect(popular.nextCursor).toBeUndefined();
  expect(search.items).toHaveLength(2);
  expect(search.hasNext).toBe(false);
  expect(search.nextCursor).toBeUndefined();
  expect(author?.items[0].title).toBe("第一庶女");
  expect(author?.hasNext).toBe(false);
  expect(category?.items.map((item) => item.externalId)).toEqual([
    "jueshishentong",
    "wushimanhuang",
  ]);
  expect(category?.hasNext).toBe(true);
  expect(category?.nextCursor).toBe("3");

  expect(requested).toEqual([
    "https://www.dingdian-xiaoshuo.com/",
    searchUrl("第一庶女"),
    searchUrl("爱心果冻"),
    "https://www.dingdian-xiaoshuo.com/category/1_2.html",
  ]);
  expect(source.browseTabs).toBeUndefined();
  expect(source.searchOrders).toBeUndefined();
});

test("Dingdian adapter does not invent pages after the homepage or for empty queries", async () => {
  const { transport, requested } = transportFor(() => dingdianHomeHtml);
  const source = createDingdianXiaoshuoSource(transport);

  const more = await source.discover("novel", "popular", "2");
  const empty = await source.search("novel", "   ");
  const badTag = await source.getTagWorks?.("not-a-category");

  expect(more).toEqual({ items: [], hasNext: false });
  expect(empty).toEqual({ items: [], hasNext: false });
  expect(badTag).toEqual({ items: [], hasNext: false });
  expect(requested).toEqual([]);
});

test("Dingdian detail fetches the catalog and deduplicates chapters in order", async () => {
  const { transport, requested } = transportFor((url) => {
    if (url === "https://www.dingdian-xiaoshuo.com/n/diyishunv/") {
      return dingdianDetailHtml;
    }
    if (url.endsWith("/xiaoshuo.html")) {
      return dingdianCatalogHtml + dingdianCatalogHtml;
    }
    return undefined;
  });
  const source = createDingdianXiaoshuoSource(transport);

  const detail = await source.getDetail("diyishunv");

  expect(detail.item.id).toBe("dingdian_xiaoshuo:diyishunv");
  expect(detail.item.title).toBe("第一庶女");
  expect(detail.item.authors).toEqual([{ name: "爱心果冻" }]);
  expect(detail.item.tags).toEqual([{ id: "1", name: "玄幻" }]);
  expect(detail.item.coverUrl).toBe(
    "https://img.c0m.io/quanben5.com/upload/book_images/14/13071.jpg",
  );
  expect(detail.item.summary?.startsWith("南宫世家庶出七小姐")).toBe(true);
  expect(detail.item.status).toBe("unknown");
  expect(detail.chapters?.map((chapter) => chapter.externalId)).toEqual([
    "diyishunv/20239",
    "diyishunv/20240",
    "diyishunv/20241",
  ]);
  expect(detail.chapters?.map((chapter) => chapter.index)).toEqual([0, 1, 2]);
  expect(detail.chapters?.[0].id).toBe("dingdian_xiaoshuo:diyishunv:diyishunv/20239");
  expect(detail.chapters?.[0].title).toBe("第一章");
  expect(requested).toEqual([
    "https://www.dingdian-xiaoshuo.com/n/diyishunv/",
    "https://www.dingdian-xiaoshuo.com/n/diyishunv/xiaoshuo.html",
  ]);
});

test("Dingdian detail keeps the work when its catalog is unavailable", async () => {
  const { transport } = transportFor((url) =>
    url === "https://www.dingdian-xiaoshuo.com/n/diyishunv/"
      ? dingdianDetailHtml
      : undefined,
  );
  const source = createDingdianXiaoshuoSource(transport);

  const detail = await source.getDetail("diyishunv");

  expect(detail.item.title).toBe("第一庶女");
  expect(detail.chapters).toEqual([]);
});

test("Dingdian detail rejects malformed book ids before making a request", async () => {
  const { transport, requested } = transportFor(() => dingdianDetailHtml);
  const source = createDingdianXiaoshuoSource(transport);
  let error: unknown;

  try {
    await source.getDetail("../outside");
  } catch (caught) {
    error = caught;
  }

  expect(error instanceof Error).toBe(true);
  expect(requested).toEqual([]);
});

test("Dingdian chapter parsing drops duplicated titles, page markers, and site hints", () => {
  const blocks = parseDingdianContentHtml(dingdianChapterHtml);

  expect(blocks).toEqual([
    {
      type: "text",
      text: "古色古香的房间里，少女一袭大红华服，咬着嘴唇坐在镜前。看着镜子里插满珠花、浓妆艳抹的自己，她慢慢放下艳红的唇膏盒，猛地咧嘴大笑起来，活脱脱的一个傻小姐。",
    },
    {
      type: "text",
      text: "血红的牙齿暴露在空气中，那鲜红的唇膏涂到鼻子和下巴上，活像个吸血的僵尸，空气中还弥漫着一股难闻刺鼻的脂粉味。",
    },
    {
      type: "text",
      text: "傻小姐握紧玉佩，抹了下眼泪后，慢慢转身，模样好不凄惨。",
    },
    {
      type: "text",
      text: "就在众人都以为她又会像往常一样跑回家去告状时，没想到，傻小姐一头撞上边上的大石头。",
    },
  ]);
  expect(
    blocks.map((block) => ("text" in block ? block.text : "")).join("\n"),
  ).not.toContain("PAGE");

  const dirty = `
    <h1 class="headline">第二章</h1>
    <div id="content">
      <p>第二章()</p>
      <script>window.ads = true;</script>
      <p>第(1/3)页</p>
      <p>正文一</p>
      <p>顶点小说网</p>
      <p>正文二</p>
    </div>
  `;
  expect(parseDingdianContentHtml(dirty)).toEqual([
    { type: "text", text: "正文一" },
    { type: "text", text: "正文二" },
  ]);
});

test("Dingdian adapter joins chapter blocks and reports an explicit empty-content error", async () => {
  const { transport, requested } = transportFor((url) =>
    url === "https://www.dingdian-xiaoshuo.com/n/diyishunv/20239.html"
      ? dingdianChapterHtml
      : undefined,
  );
  const source = createDingdianXiaoshuoSource(transport);

  const blocks = await source.getNovelContent?.("diyishunv/20239");

  expect(blocks).toEqual([
    {
      type: "text",
      text: "古色古香的房间里，少女一袭大红华服，咬着嘴唇坐在镜前。看着镜子里插满珠花、浓妆艳抹的自己，她慢慢放下艳红的唇膏盒，猛地咧嘴大笑起来，活脱脱的一个傻小姐。",
    },
    {
      type: "text",
      text: "血红的牙齿暴露在空气中，那鲜红的唇膏涂到鼻子和下巴上，活像个吸血的僵尸，空气中还弥漫着一股难闻刺鼻的脂粉味。",
    },
    {
      type: "text",
      text: "傻小姐握紧玉佩，抹了下眼泪后，慢慢转身，模样好不凄惨。",
    },
    {
      type: "text",
      text: "就在众人都以为她又会像往常一样跑回家去告状时，没想到，傻小姐一头撞上边上的大石头。",
    },
  ]);
  expect(requested).toEqual([
    "https://www.dingdian-xiaoshuo.com/n/diyishunv/20239.html",
  ]);

  const emptySource = createDingdianXiaoshuoSource(
    transportFor(() => "<html><body>error code: 502</body></html>").transport,
  );
  let error: unknown;
  try {
    await emptySource.getNovelContent?.("diyishunv/20239");
  } catch (caught) {
    error = caught;
  }

  expect(error instanceof Error).toBe(true);
  expect((error as Error).message).toBe(NOVEL_CONTENT_EMPTY);
  expect((error as Error & { code?: string }).code).toBe(NOVEL_CONTENT_EMPTY);
});

test("Dingdian chapter parser handles a catalog fragment in isolation", () => {
  const chapters = parseDingdianChaptersHtml(
    dingdianCatalogHtml,
    "dingdian_xiaoshuo:diyishunv",
    "diyishunv",
  );

  expect(chapters.map((chapter) => chapter.externalId)).toEqual([
    "diyishunv/20239",
    "diyishunv/20240",
    "diyishunv/20241",
  ]);
  expect(chapters.map((chapter) => chapter.index)).toEqual([0, 1, 2]);
  expect(parseDingdianDetailHtml(dingdianDetailHtml, "diyishunv", FIXED_NOW).chapters).toEqual(
    [],
  );
});
