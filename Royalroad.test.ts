import { expect, test } from "nsh/test";
import {
  createRoyalroadSource,
  parseRoyalroadAuthorFictionsHtml,
  parseRoyalroadContentHtml,
  parseRoyalroadDetailHtml,
  parseRoyalroadListHtml,
  parseRoyalroadNextPage,
} from "./src/sources/novel/royalroad";
import { NOVEL_CONTENT_EMPTY } from "./src/sources/types";
import type { HttpTransport } from "./src/sources/types";
import {
  royalroadAuthorFictionsHtml,
  royalroadChapterHtml,
  royalroadDetailHtml,
  royalroadLockedDetailHtml,
  royalroadSearchCardsHtml,
  royalroadSearchPaginationHtml,
  royalroadTableFallbackDetailHtml,
} from "./test/royalroad.fixtures";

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

test("Royal Road list parsing reads real search cards", () => {
  const items = parseRoyalroadListHtml(royalroadSearchCardsHtml, FIXED_NOW);

  expect(items.map((item) => item.externalId)).toEqual(["21220", "36735"]);
  expect(items[0].id).toBe("royalroad:21220");
  expect(items[0].sourceId).toBe("royalroad");
  expect(items[0].kind).toBe("novel");
  expect(items[0].title).toBe("Mother of Learning");
  expect(items[0].coverUrl).toBe(
    "https://www.royalroadcdn.com/public/covers-full/21220-mother-of-learning.webp?time=1637247458",
  );
  expect(items[0].coverReferer).toBe("https://www.royalroad.com/");
  expect(items[0].status).toBe("completed");
  expect(items[0].authors).toEqual([]);
  expect(items[0].tags).toEqual([
    { id: "loop", name: "Time Loop" },
    { id: "adventure", name: "Adventure" },
    { id: "fantasy", name: "Fantasy" },
  ]);
  expect(items[0].summary).toContain("Zorian is a teenage mage");
  expect(items[0].updatedAt).toBe(Date.parse("2023-07-06T17:47:41Z"));
  expect(items[1].title).toBe("The Perfect Run");
  expect(items[1].tags.map((tag) => tag.id)).toEqual(["loop", "anti-hero_lead", "comedy"]);
  expect(items[1].updatedAt).toBe(1755938760 * 1000);
  expect(parseRoyalroadNextPage(royalroadSearchPaginationHtml)).toBe("2");
  expect(parseRoyalroadNextPage(royalroadSearchCardsHtml)).toBeUndefined();
});

test("Royal Road detail parsing reads all embedded chapters and access flags", () => {
  const parsed = parseRoyalroadDetailHtml(royalroadDetailHtml, "21220", FIXED_NOW);

  expect(parsed.item.id).toBe("royalroad:21220");
  expect(parsed.item.title).toBe("Mother of Learning");
  expect(parsed.item.coverUrl).toBe(
    "https://www.royalroadcdn.com/public/covers-full/21220-mother-of-learning.webp?time=1637247458",
  );
  expect(parsed.item.authors).toEqual([{ id: "100374", name: "nobody103" }]);
  expect(parsed.item.tags.map((tag) => tag.id)).toEqual([
    "loop",
    "adventure",
    "fantasy",
    "mystery",
  ]);
  expect(parsed.item.summary).toContain("Zorian is a teenage mage");
  expect(parsed.item.summary).toContain("As it happens, time is something");
  expect(parsed.item.status).toBe("completed");
  expect(parsed.item.updatedAt).toBe(Date.parse("2018-10-28T21:45:44Z"));
  expect(parsed.chapters).toEqual([
    {
      id: "royalroad:21220:21220/301778",
      mediaId: "royalroad:21220",
      externalId: "21220/301778",
      index: 0,
      title: "1. Good Morning Brother",
      publishedAt: Date.parse("2018-10-28T21:34:43Z"),
    },
    {
      id: "royalroad:21220:21220/301781",
      mediaId: "royalroad:21220",
      externalId: "21220/301781",
      index: 1,
      title: "2. Life’s Little Problems",
      publishedAt: Date.parse("2018-10-28T21:45:44Z"),
    },
  ]);
  expect(parsed.chapterAccess).toEqual({
    "21220/301778": true,
    "21220/301781": true,
  });
});

test("Royal Road falls back to the chapter table when window.chapters is missing", () => {
  const parsed = parseRoyalroadDetailHtml(royalroadTableFallbackDetailHtml, "21220", FIXED_NOW);

  expect(parsed.chapters.map((chapter) => chapter.externalId)).toEqual([
    "21220/301778",
    "21220/301781",
  ]);
  expect(parsed.chapters.map((chapter) => chapter.title)).toEqual([
    "1. Good Morning Brother",
    "2. Life’s Little Problems",
  ]);
  expect(parsed.chapters[0].publishedAt).toBe(1540762483 * 1000);
  expect(parsed.chapterAccess).toEqual({});
  expect(parsed.item.title).toBe("Mother of Learning");
});

test("Royal Road adapter requests real browse, search and tag urls and cursors", async () => {
  const { transport, requested } = transportFor((url) =>
    url.includes("/fictions/")
      ? royalroadSearchCardsHtml + royalroadSearchPaginationHtml
      : undefined,
  );
  const source = createRoyalroadSource(transport);

  const popular = await source.discover("novel", "popular");
  const latest = await source.discover("novel", "latest", "2");
  const search = await source.search("novel", "shadow");
  const ordered = await source.search("novel", "shadow", "2", "views");
  const favorites = await source.search("novel", "shadow", undefined, "favorites");
  const tagWorks = await source.getTagWorks?.("loop", "2");
  const empty = await source.search("novel", "   ");

  expect(popular.items[0].externalId).toBe("21220");
  expect(popular.hasNext).toBe(true);
  expect(popular.nextCursor).toBe("2");
  expect(latest.nextCursor).toBe("2");
  expect(search.items[1].title).toBe("The Perfect Run");
  expect(ordered.items[0].title).toBe("Mother of Learning");
  expect(favorites.items.length).toBe(2);
  expect(tagWorks?.items[0].externalId).toBe("21220");
  expect(empty).toEqual({ items: [], hasNext: false });
  expect(requested).toEqual([
    "https://www.royalroad.com/fictions/trending",
    "https://www.royalroad.com/fictions/new?page=2",
    "https://www.royalroad.com/fictions/search?title=shadow&orderBy=relevance&dir=desc",
    "https://www.royalroad.com/fictions/search?title=shadow&orderBy=views&dir=desc&page=2",
    "https://www.royalroad.com/fictions/search?title=shadow&orderBy=followers&dir=desc",
    "https://www.royalroad.com/fictions/search?tagsAdd=loop&page=2",
  ]);
  expect(source.browseTabs).toEqual([
    "popular",
    "latest",
    "weekly",
    "updated",
    "rookie",
    "recommended",
  ]);
  expect(source.searchOrders).toEqual([
    "relevance",
    "popular",
    "latest",
    "updated",
    "views",
    "favorites",
    "length",
  ]);
});

test("Royal Road detail then chapter returns reader blocks without site chrome or ads", async () => {
  const { transport, requested, referers } = transportFor((url) => {
    if (url === "https://www.royalroad.com/fiction/21220") return royalroadDetailHtml;
    if (url === "https://www.royalroad.com/fiction/21220/chapter/301778") {
      return royalroadChapterHtml;
    }
    return undefined;
  });
  const source = createRoyalroadSource(transport);

  const detail = await source.getDetail("21220");
  const blocks = await source.getNovelContent?.("21220/301778");

  expect(detail.item.title).toBe("Mother of Learning");
  expect(blocks).toEqual([
    { type: "text", text: "Chapter 001" },
    { type: "text", text: "Good Morning Brother" },
    {
      type: "text",
      text: "Zorian’s eyes abruptly shot open as a sharp pain erupted from his stomach. His whole body convulsed, buckling against the object that fell on him, and suddenly he was wide awake, not a trace of drowsiness in his mind.",
    },
    {
      type: "text",
      text: "“Good morning, brother!” an annoyingly cheerful voice sounded right on top of him. “Morning, morning, MORNING!!!”",
    },
  ]);
  const joined = (blocks ?? [])
    .map((block) => (block.type === "text" ? block.text : ""))
    .join("\n");
  expect(joined).not.toContain("Advertisement");
  expect(joined).not.toContain("A note from");
  expect(joined).not.toContain("shouldNotAppear");
  expect(requested).toEqual([
    "https://www.royalroad.com/fiction/21220",
    "https://www.royalroad.com/fiction/21220/chapter/301778",
  ]);
  expect(referers).toEqual([
    "https://www.royalroad.com/",
    "https://www.royalroad.com/fiction/21220",
  ]);
});

test("Royal Road verifies chapter access on its own when the detail was not loaded", async () => {
  const { transport, requested } = transportFor((url) => {
    if (url === "https://www.royalroad.com/fiction/21220") return royalroadDetailHtml;
    if (url === "https://www.royalroad.com/fiction/21220/chapter/301778") {
      return royalroadChapterHtml;
    }
    return undefined;
  });
  const source = createRoyalroadSource(transport);

  const blocks = await source.getNovelContent?.("21220/301778");

  expect(blocks?.length).toBe(4);
  expect(requested).toEqual([
    "https://www.royalroad.com/fiction/21220",
    "https://www.royalroad.com/fiction/21220/chapter/301778",
  ]);
});

test("Royal Road refuses a locked early-access chapter without fetching its page", async () => {
  const { transport, requested } = transportFor((url) => {
    if (url === "https://www.royalroad.com/fiction/21220") return royalroadLockedDetailHtml;
    if (url === "https://www.royalroad.com/fiction/21220/chapter/301781") {
      return royalroadChapterHtml;
    }
    return undefined;
  });
  const source = createRoyalroadSource(transport);
  const detail = await source.getDetail("21220");
  let error: unknown;

  try {
    await source.getNovelContent?.("21220/301781");
  } catch (caught) {
    error = caught;
  }

  expect(detail.chapters?.length).toBe(2);
  expect(detail.chapters?.[1].externalId).toBe("21220/301781");
  expect(error instanceof Error).toBe(true);
  expect((error as Error).message).toBe(NOVEL_CONTENT_EMPTY);
  expect((error as { code?: string }).code).toBe(NOVEL_CONTENT_EMPTY);
  expect(requested).toEqual(["https://www.royalroad.com/fiction/21220"]);
});

test("Royal Road reports NOVEL_CONTENT_EMPTY when the chapter page has no content root", async () => {
  const { transport } = transportFor((url) => {
    if (url === "https://www.royalroad.com/fiction/21220") return royalroadDetailHtml;
    if (url === "https://www.royalroad.com/fiction/21220/chapter/301778") {
      return "<html><body>error code: 502</body></html>";
    }
    return undefined;
  });
  const source = createRoyalroadSource(transport);
  await source.getDetail("21220");
  let error: unknown;

  try {
    await source.getNovelContent?.("21220/301778");
  } catch (caught) {
    error = caught;
  }

  expect(parseRoyalroadContentHtml("<html><body>error code: 502</body></html>")).toEqual([]);
  expect(error instanceof Error).toBe(true);
  expect((error as Error).message).toBe(NOVEL_CONTENT_EMPTY);
  expect((error as { code?: string }).code).toBe(NOVEL_CONTENT_EMPTY);
});

test("Royal Road author works use the profile fiction cards and real author url", async () => {
  const { transport, requested } = transportFor((url) =>
    url.startsWith("https://www.royalroad.com/profile/") ? royalroadAuthorFictionsHtml : undefined,
  );
  const source = createRoyalroadSource(transport);

  const page = await source.getAuthorWorks?.("100374", "2");

  expect(page?.items.map((item) => item.externalId)).toEqual(["71045", "49033"]);
  expect(page?.items[0].title).toBe("Zenith of Sorcery");
  expect(page?.items[0].authors).toEqual([{ id: "100374", name: "nobody103" }]);
  expect(page?.items[0].status).toBe("ongoing");
  expect(page?.items[0].summary).toContain("After years of exile");
  expect(page?.items[1].title).toBe("Mother of Learning: The AU Chapters");
  expect(page?.items[1].coverUrl).toBe(
    "https://www.royalroad.com/dist/img/nocover-new-min.png",
  );
  expect(page?.items[1].status).toBe("unknown");
  expect(page?.hasNext).toBe(false);
  expect(requested).toEqual(["https://www.royalroad.com/profile/100374/fictions?page=2"]);
  expect(parseRoyalroadAuthorFictionsHtml(royalroadAuthorFictionsHtml, "100374")[0].authors[0])
    .toEqual({ id: "100374", name: "nobody103" });
});

test("Royal Road rejects malformed ids before making a request", async () => {
  const { transport, requested } = transportFor(() => royalroadDetailHtml);
  const source = createRoyalroadSource(transport);

  await expect(source.getDetail("not-a-fic")).rejects.toThrow();
  await expect(source.getNovelContent!("21220")).rejects.toThrow();
  await expect(source.getAuthorWorks!("nobody103")).rejects.toThrow();
  expect(requested).toEqual([]);
});
