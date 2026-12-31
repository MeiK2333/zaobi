import { expect, test } from "nsh/test";
import {
  createWuxiaworldSource,
  parseWuxiaworldCatalogPageCount,
  parseWuxiaworldChaptersHtml,
  parseWuxiaworldContentHtml,
  parseWuxiaworldDetailHtml,
  parseWuxiaworldListHtml,
  parseWuxiaworldNextCursor,
} from "./src/sources/novel/wuxiaworld";
import { NOVEL_CONTENT_EMPTY } from "./src/sources/types";
import type { HttpTransport } from "./src/sources/types";
import {
  wuxiaworldChapterHtml,
  wuxiaworldDetailHtml,
  wuxiaworldDetailPage2Html,
  wuxiaworldPremiumChapterHtml,
  wuxiaworldSearchCardHtml,
  wuxiaworldSearchPagerHtml,
} from "./test/wuxiaworld.fixtures";

const FIXED_NOW = Date.parse("2026-12-31T17:00:00+08:00");

function response(url: string, bodyText: string) {
  return { url, status: 200, headers: {}, bodyText };
}

function transportFor(bodyFor: (url: string) => string | undefined): {
  transport: HttpTransport;
  requested: string[];
  referers: string[];
} {
  const requested: string[] = [];
  const referers: string[] = [];
  return {
    requested,
    referers,
    transport: {
      async fetch(req) {
        requested.push(req.url);
        referers.push(req.headers?.Referer ?? "");
        const bodyText = bodyFor(req.url);
        if (bodyText === undefined) {
          return { url: req.url, status: 404, headers: {}, bodyText: "" };
        }
        return response(req.url, bodyText);
      },
    },
  };
}

test("Wuxiaworld list parsing reads real browse and search cards", () => {
  const items = parseWuxiaworldListHtml(wuxiaworldSearchCardHtml, FIXED_NOW);

  expect(items.map((item) => item.externalId)).toEqual(["nine-star-hegemon", "overgeared"]);
  expect(items[0].id).toBe("wuxiaworld:nine-star-hegemon");
  expect(items[0].sourceId).toBe("wuxiaworld");
  expect(items[0].kind).toBe("novel");
  expect(items[0].title).toBe("Nine Star Hegemon Body Art");
  expect(items[0].coverUrl).toBe(
    "https://cdn.wuxiaworld.com/images/covers/nshba.webp?v=5218d9f522a14ba8a15851050ddd55109714b22f",
  );
  expect(items[0].coverReferer).toBe("https://www.wuxiaworld.com/");
  expect(items[0].status).toBe("ongoing");
  expect(items[0].authors).toEqual([]);
  expect(items[0].tags).toEqual([]);
  expect(items[0].summary).toContain("Long Chen");
  expect(items[0].updatedAt).toBe(FIXED_NOW);
  expect(items[1].title).toBe("Overgeared");
  expect(items[1].status).toBe("completed");
  expect(parseWuxiaworldNextCursor(wuxiaworldSearchPagerHtml)).toBe("64");
});

test("Wuxiaworld detail parsing keeps metadata, synopsis and the first TOC page", () => {
  const parsed = parseWuxiaworldDetailHtml(wuxiaworldDetailHtml, "starcatcher", FIXED_NOW);

  expect(parsed.pageCount).toBe(2);
  expect(parsed.item.id).toBe("wuxiaworld:starcatcher");
  expect(parsed.item.title).toBe("Starcatcher");
  expect(parsed.item.coverUrl).toBe(
    "https://cdn.wuxiaworld.com/images/covers/sc.webp?v=d9ccbacf6723f176f80264e56cbdcc85319e7fa3",
  );
  expect(parsed.item.authors).toEqual([{ name: "Chen Ran (辰燃)" }]);
  expect(parsed.item.status).toBe("ongoing");
  expect(parsed.item.tags).toEqual([]);
  expect(parsed.item.summary?.startsWith("Earth, or the Blue Planet, has fallen.")).toBe(true);
  expect(parsed.item.summary).not.toContain("Official Blurb");
  expect(parsed.chapters.map((chapter) => chapter.externalId)).toEqual([
    "starcatcher/sc-chapter-1",
    "starcatcher/sc-chapter-2",
  ]);
  expect(parsed.chapters[0]).toEqual({
    id: "wuxiaworld:starcatcher:starcatcher/sc-chapter-1",
    mediaId: "wuxiaworld:starcatcher",
    externalId: "starcatcher/sc-chapter-1",
    index: 0,
    title: "Chapter 1: Locksmith",
  });
  expect(parseWuxiaworldCatalogPageCount(wuxiaworldDetailHtml)).toBe(2);
});

test("Wuxiaworld catalog pages filter other novels and keep only that book's chapters", () => {
  const chapters = parseWuxiaworldChaptersHtml(
    wuxiaworldDetailPage2Html,
    "wuxiaworld:starcatcher",
    "starcatcher",
  );

  expect(chapters.map((chapter) => chapter.externalId)).toEqual([
    "starcatcher/sc-chapter-2",
    "starcatcher/sc-chapter-3",
  ]);
  expect(chapters[0].index).toBe(0);
});

test("Wuxiaworld adapter requests real browse and search urls and cursors", async () => {
  const { transport, requested, referers } = transportFor((url) =>
    url.includes("/novels?")
      ? wuxiaworldSearchCardHtml + wuxiaworldSearchPagerHtml
      : undefined,
  );
  const source = createWuxiaworldSource(transport);

  const popular = await source.discover("novel", "popular");
  const latest = await source.discover("novel", "latest", "296");
  const search = await source.search("novel", "the", undefined, "popular");
  const ordered = await source.search("novel", "the", "64", "length");
  const empty = await source.search("novel", "   ");

  expect(popular.items[0].externalId).toBe("nine-star-hegemon");
  expect(popular.hasNext).toBe(true);
  expect(popular.nextCursor).toBe("64");
  expect(latest.nextCursor).toBe("64");
  expect(search.items[0].title).toBe("Nine Star Hegemon Body Art");
  expect(search.nextCursor).toBe("64");
  expect(ordered.items.length).toBe(2);
  expect(empty).toEqual({ items: [], hasNext: false });
  expect(requested).toEqual([
    "https://lite.wuxiaworld.com/novels?sort=popular",
    "https://lite.wuxiaworld.com/novels?sort=new&after=296",
    "https://lite.wuxiaworld.com/novels?q=the&sort=popular",
    "https://lite.wuxiaworld.com/novels?q=the&sort=chapters&after=64",
  ]);
  expect(referers.every((referer) => referer === "https://lite.wuxiaworld.com/")).toBe(true);
  expect(source.browseTabs).toEqual(["popular", "latest"]);
  expect(source.searchOrders).toEqual(["popular", "latest", "length"]);
  // Wuxiaworld exposes author names as plain text and genres without a tag page.
  expect(source.getAuthorWorks).toBeUndefined();
  expect(source.getTagWorks).toBeUndefined();
});

test("Wuxiaworld detail pulls every TOC page and deduplicates in order", async () => {
  const { transport, requested } = transportFor((url) => {
    if (url.includes("?toc=2")) return wuxiaworldDetailPage2Html;
    return wuxiaworldDetailHtml;
  });
  const source = createWuxiaworldSource(transport);

  const detail = await source.getDetail("starcatcher");

  expect(detail.item.title).toBe("Starcatcher");
  expect(detail.chapters?.map((chapter) => chapter.externalId)).toEqual([
    "starcatcher/sc-chapter-1",
    "starcatcher/sc-chapter-2",
    "starcatcher/sc-chapter-3",
  ]);
  expect(detail.chapters?.map((chapter) => chapter.index)).toEqual([0, 1, 2]);
  expect(requested).toEqual([
    "https://lite.wuxiaworld.com/novel/starcatcher",
    "https://lite.wuxiaworld.com/novel/starcatcher?toc=2",
  ]);
});

test("Wuxiaworld detail keeps the first catalog page when a later page fails", async () => {
  const { transport } = transportFor((url) =>
    url.includes("?toc=2") ? undefined : wuxiaworldDetailHtml,
  );
  const source = createWuxiaworldSource(transport);

  const detail = await source.getDetail("starcatcher");

  expect(detail.chapters?.map((chapter) => chapter.externalId)).toEqual([
    "starcatcher/sc-chapter-1",
    "starcatcher/sc-chapter-2",
  ]);
});

test("Wuxiaworld chapter parsing keeps reader text and drops ads, scripts and page chrome", async () => {
  const { transport, requested, referers } = transportFor(() => wuxiaworldChapterHtml);
  const source = createWuxiaworldSource(transport);

  const blocks = await source.getNovelContent?.("overgeared/og-chapter-1");

  expect(blocks).toEqual([
    { type: "text", text: "Prologue" },
    { type: "text", text: "“Five minutes left!”" },
    {
      type: "text",
      text: "Eight of the top-ranked players were gathered in one place on the 4th floor of Cokro Island’s dungeon. The highest-ranked among them was Peak Sword, who was 16th on the overall unified rankings. Behind them were 200 elite members of the Silver Knights Guild.",
    },
  ]);
  const joined = (blocks ?? []).map((block) => (block.type === "text" ? block.text : "")).join("\n");
  expect(joined).not.toContain("Advertisement");
  expect(joined).not.toContain("should not be read");
  expect(joined).not.toContain("Next →");
  expect(requested).toEqual([
    "https://lite.wuxiaworld.com/novel/overgeared/og-chapter-1",
  ]);
  expect(referers).toEqual(["https://lite.wuxiaworld.com/novel/overgeared"]);
});

test("Wuxiaworld premium chapter pages leave no body and report NOVEL_CONTENT_EMPTY", async () => {
  const { transport } = transportFor(() => wuxiaworldPremiumChapterHtml);
  const source = createWuxiaworldSource(transport);
  let error: unknown;

  try {
    await source.getNovelContent?.("the-overlord-of-puluo/puluo-chapter-540.2");
  } catch (caught) {
    error = caught;
  }

  expect(parseWuxiaworldContentHtml(wuxiaworldPremiumChapterHtml)).toEqual([]);
  expect(error instanceof Error).toBe(true);
  expect((error as Error).message).toBe(NOVEL_CONTENT_EMPTY);
  expect((error as { code?: string }).code).toBe(NOVEL_CONTENT_EMPTY);
});

test("Wuxiaworld rejects malformed ids before making a request", async () => {
  const { transport, requested } = transportFor(() => wuxiaworldChapterHtml);
  const source = createWuxiaworldSource(transport);

  await expect(source.getDetail("../escape")).rejects.toThrow();
  await expect(source.getNovelContent!("not-a-chapter")).rejects.toThrow();
  expect(requested).toEqual([]);
});
