import { expect, test } from "nsh/test";
import {
  createAsianfanficsSource,
  parseAsianfanficsContentHtml,
  parseAsianfanficsDescriptionHtml,
  parseAsianfanficsDetailHtml,
  parseAsianfanficsListHtml,
  parseAsianfanficsPageHasNext,
} from "./src/sources/novel/asianfanfics";
import { NOVEL_CONTENT_EMPTY } from "./src/sources/types";
import type { HttpTransport } from "./src/sources/types";
import {
  asianfanficsAuthorProfileHtml,
  asianfanficsAuthorStoriesPage2Html,
  asianfanficsAuthorStoriesHtml,
  asianfanficsChapterFragmentHtml,
  asianfanficsChapterFragmentPath,
  asianfanficsChapterHtml,
  asianfanficsCompletedStoryCardHtml,
  asianfanficsDescriptionHtml,
  asianfanficsDescriptionPath,
  asianfanficsDetailHtml,
  asianfanficsEndPaginationHtml,
  asianfanficsImageChapterFragmentHtml,
  asianfanficsImageChapterFragmentPath,
  asianfanficsImageChapterHtml,
  asianfanficsLockedChapterHtml,
  asianfanficsOngoingDetailHtml,
  asianfanficsPagedChapterHtml,
  asianfanficsSanitizedContentFragmentHtml,
  asianfanficsSearchPaginationHtml,
  asianfanficsSearchResultsHtml,
  asianfanficsTagResultsHtml,
} from "./test/asianfanfics.fixtures";

const FIXED_NOW = Date.parse("2026-12-31T17:00:00+08:00");
const STORY_BASE = "https://www.asianfanfics.com";

interface RecordedRequest {
  url: string;
  headers?: Record<string, string> | null;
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
        requests.push({ url: req.url, headers: req.headers });
        const bodyText = bodyFor(req.url);
        if (bodyText === undefined) {
          return { url: req.url, status: 404, headers: {}, bodyText: "" };
        }
        return { url: req.url, status: 200, headers: {}, bodyText };
      },
    },
  };
}

function urls(requests: RecordedRequest[]): string[] {
  return requests.map((request) => request.url);
}

test("AsianFanfics list parsing maps real cards and de-duplicates stories", () => {
  const items = parseAsianfanficsListHtml(asianfanficsSearchResultsHtml, FIXED_NOW);

  expect(items.map((item) => item.externalId)).toEqual(["588111", "868818", "707701"]);
  expect(items[0]).toEqual({
    id: "asianfanfics:588111",
    sourceId: "asianfanfics",
    externalId: "588111",
    kind: "novel",
    title: "L.O.V.E",
    coverUrl: "https://photo.asianfanfics.com/thumb_story_cover/588111_8a8382.jpg",
    coverReferer: "https://www.asianfanfics.com/",
    authors: [{ id: "TAOpandy", name: "TAOpandy" }],
    tags: [
      { id: "love", name: "love" },
      { id: "bap", name: "bap" },
      { id: "traineedays", name: "traineedays" },
    ],
    summary:
      "“In order to succeed, your desire for success should be greater than your fear of failure. ” l.o.v.e ,",
    status: "ongoing",
    updatedAt: Date.parse("2014-01-02T00:00:00Z"),
  });
  expect(items[1].coverUrl).toBe("");
  expect(items[1].status).toBe("ongoing");
  expect(items[1].summary).toBe("A series of one shot story about love.");
  expect(items[2].status).toBe("completed");
  expect(items[2].title).toBe("Love");
  expect(items[2].updatedAt).toBe(Date.parse("2016-03-13T00:00:00Z"));

  const duplicated = parseAsianfanficsListHtml(
    asianfanficsCompletedStoryCardHtml + asianfanficsCompletedStoryCardHtml,
    FIXED_NOW,
  );
  expect(duplicated.map((item) => item.externalId)).toEqual(["707701"]);

  expect(parseAsianfanficsPageHasNext(asianfanficsSearchPaginationHtml, 1)).toBe(true);
  expect(parseAsianfanficsPageHasNext(asianfanficsSearchResultsHtml, 1)).toBe(true);
  expect(parseAsianfanficsPageHasNext(asianfanficsSearchResultsHtml, 100)).toBe(false);
  expect(parseAsianfanficsPageHasNext(asianfanficsEndPaginationHtml, 2)).toBe(false);
});

test("AsianFanfics detail parsing returns every chapter once in table-of-contents order", () => {
  const parsed = parseAsianfanficsDetailHtml(asianfanficsDetailHtml, "285387", FIXED_NOW);

  expect(parsed.item.id).toBe("asianfanfics:285387");
  expect(parsed.item.title).toBe("Then Came You");
  expect(parsed.item.coverUrl).toBe(
    "https://photo.asianfanfics.com/story_cover/285387_b86a44.jpg",
  );
  expect(parsed.item.coverReferer).toBe("https://www.asianfanfics.com/");
  expect(parsed.item.authors).toEqual([{ id: "YoungWoo17", name: "YoungWoo17" }]);
  expect(parsed.item.tags.map((tag) => tag.id)).toEqual([
    "hunhan",
    "taoris",
    "baekyeol",
    "kaisoo",
    "xiuchen",
    "sulay",
    "chanbaek",
  ]);
  expect(parsed.item.status).toBe("completed");
  expect(parsed.item.updatedAt).toBe(Date.parse("2017-03-05T00:00:00Z"));
  expect(parsed.item.summary).toBeUndefined();
  expect(parsed.descriptionPath).toBe(asianfanficsDescriptionPath);

  expect(parsed.chapters.length).toBe(24);
  expect(parsed.chapters[0]).toEqual({
    id: "asianfanfics:285387:285387/1",
    mediaId: "asianfanfics:285387",
    externalId: "285387/1",
    index: 0,
    title: "PROLOGUE - THE KISS",
  });
  expect(parsed.chapters[1].externalId).toBe("285387/2");
  expect(parsed.chapters[23].title).toBe("AUTHOR'S NOTE");
  expect(parsed.chapters.map((chapter) => chapter.index)).toEqual(
    Array.from({ length: 24 }, (_, index) => index),
  );
  expect(parsed.chapters.some((chapter) => chapter.externalId === "285387/0")).toBe(false);
});

test("AsianFanfics ongoing detail has no completed badge and uses the supplied fallback time", () => {
  const parsed = parseAsianfanficsDetailHtml(asianfanficsOngoingDetailHtml, "588111", FIXED_NOW);

  expect(parsed.item.title).toBe("L.O.V.E");
  expect(parsed.item.status).toBe("ongoing");
  expect(parsed.item.coverUrl).toBe(
    "https://photo.asianfanfics.com/story_cover/588111_8a8382.jpg",
  );
  expect(parsed.item.authors).toEqual([{ id: "TAOpandy", name: "TAOpandy" }]);
  expect(parsed.item.updatedAt).toBe(Date.parse("2014-01-02T00:00:00Z"));
  expect(parsed.chapters).toEqual([]);
  expect(parsed.descriptionPath).toBeUndefined();
});

test("AsianFanfics description fragments become clean summaries", () => {
  const summary = parseAsianfanficsDescriptionHtml(asianfanficsDescriptionHtml) ?? "";

  expect(summary.startsWith("Title: Then Came You")).toBe(true);
  expect(summary.includes("Length: Chaptered")).toBe(true);
  expect(summary.includes("25.media.tumblr.com")).toBe(false);
  expect(summary.includes("<p>")).toBe(false);
  expect(parseAsianfanficsDescriptionHtml(asianfanficsChapterHtml)).toBeUndefined();
});

test("AsianFanfics chapter fragments become text and image blocks and drop site chrome", () => {
  const chapterUrl = `${STORY_BASE}/story/view/285387/1`;
  const blocks = parseAsianfanficsContentHtml(asianfanficsChapterFragmentHtml, chapterUrl);

  expect(blocks.length).toBe(9);
  expect(blocks[0]).toEqual({
    type: "text",
    text:
      "If it was any other day Park Chanyeol would have just stayed inside his black C4 Corvette and waited for help, waited for his assistant-slash-bodyguard-slash-longtime friend Zitao to come get him and have his beloved car, Joey, towed for repair. But it wasn't any other day. Today, his agency was sealing the deal with a new talent as well as joining a collaboration that will surely rock the country's music industry. And damnit, he was running late.",
  });
  expect(blocks.every((block) => block.type === "text")).toBe(true);

  const imageBlocks = parseAsianfanficsContentHtml(
    asianfanficsImageChapterFragmentHtml,
    `${STORY_BASE}/story/view/539157/2`,
  );
  expect(imageBlocks.length).toBe(107);
  expect(imageBlocks.filter((block) => block.type === "image").length).toBe(50);
  expect(imageBlocks[0]).toEqual({ type: "text", text: "IDOL OLYMPIC PHOTOS/GIFS :" });
  expect(imageBlocks[1]).toEqual({
    type: "image",
    url: "http://25.media.tumblr.com/7058755cb983aeb06014f5eb32765ba7/tumblr_msj390Jhv81qhmxnlo1_500.jpg",
    referer: `${STORY_BASE}/story/view/539157/2`,
  });

  const sanitized = parseAsianfanficsContentHtml(
    asianfanficsSanitizedContentFragmentHtml,
    chapterUrl,
  );
  expect(sanitized).toEqual(blocks);
  expect(JSON.stringify(sanitized).includes("adsbygoogle")).toBe(false);
  expect(JSON.stringify(sanitized).includes("subscribe")).toBe(false);
  expect(parseAsianfanficsContentHtml(asianfanficsLockedChapterHtml, chapterUrl)).toEqual([]);
});

test("AsianFanfics adapter browses and searches real rating-filtered endpoints", async () => {
  const { transport, requests } = transportFor(() => asianfanficsSearchResultsHtml);
  const source = createAsianfanficsSource(transport);

  expect(source.id).toBe("asianfanfics");
  expect(source.name).toBe("AsianFanfics");
  expect(source.kinds).toEqual(["novel"]);
  expect(source.defaultReferer).toBe("https://www.asianfanfics.com/");
  expect(source.browseTabs).toEqual(["latest", "popular", "recommended"]);
  expect(source.searchOrders).toEqual(["relevance", "latest"]);

  const latest = await source.discover("novel", "latest");
  expect(latest.items[0].externalId).toBe("588111");
  expect(latest.hasNext).toBe(true);
  expect(latest.nextCursor).toBe("2");
  const trending = await source.discover("novel", "popular");
  expect(trending.nextCursor).toBe("2");
  await source.discover("novel", "recommended");

  const search = await source.search("novel", "love");
  expect(search.items.length).toBe(3);
  expect(search.nextCursor).toBe("2");
  const recent = await source.search("novel", "love", "2", "latest");
  expect(recent.items.length).toBe(3);

  const tooShort = await source.search("novel", "a");
  const blank = await source.search("novel", "   ");
  expect(tooShort).toEqual({ items: [], hasNext: false });
  expect(blank).toEqual({ items: [], hasNext: false });

  expect(urls(requests)).toEqual([
    `${STORY_BASE}/htmx/browse/en/latest?page=1&rating=g`,
    `${STORY_BASE}/htmx/browse/en/trending?page=1&rating=g`,
    `${STORY_BASE}/htmx/browse/en/featured?page=1&rating=g`,
    `${STORY_BASE}/htmx/browse/search?q=love&page=1&rating=g`,
    `${STORY_BASE}/htmx/browse/search?q=love&page=2&rating=g&sort=recent`,
  ]);
  expect(requests[3].headers?.Referer).toBe(
    `${STORY_BASE}/browse/search?q=love&rating=g`,
  );
  expect(requests[4].headers?.Referer).toBe(
    `${STORY_BASE}/browse/search?q=love&rating=g&sort=recent`,
  );
});

test("AsianFanfics detail loads the optional description and falls back when it fails", async () => {
  const detailUrl = `${STORY_BASE}/story/view/285387`;
  const descriptionUrl = `${STORY_BASE}${asianfanficsDescriptionPath}`;
  const loaded = transportFor((url) => {
    if (url === detailUrl) return asianfanficsDetailHtml;
    if (url === descriptionUrl) return asianfanficsDescriptionHtml;
    return undefined;
  });
  const withSummary = await createAsianfanficsSource(loaded.transport).getDetail("285387");

  expect(withSummary.item.title).toBe("Then Came You");
  expect(withSummary.item.summary?.startsWith("Title: Then Came You")).toBe(true);
  expect(withSummary.chapters?.length).toBe(24);
  expect(urls(loaded.requests)).toEqual([detailUrl, descriptionUrl]);
  expect(loaded.requests[1].headers?.Referer).toBe(detailUrl);

  const missing = transportFor((url) => (url === detailUrl ? asianfanficsDetailHtml : undefined));
  const fallback = await createAsianfanficsSource(missing.transport).getDetail("285387");

  expect(fallback.item.title).toBe("Then Came You");
  expect(fallback.item.summary).toBeUndefined();
  expect(fallback.chapters?.length).toBe(24);
  expect(urls(missing.requests)).toEqual([detailUrl, descriptionUrl]);
});

test("AsianFanfics adapter paginates author and tag listings with stable cursors", async () => {
  const profileUrl = `${STORY_BASE}/profile/u/YoungWoo17`;
  const { transport, requests } = transportFor((url) => {
    if (url === profileUrl) return asianfanficsAuthorProfileHtml;
    if (url.endsWith("/htmx/profile/123479/stories?page=2")) {
      return asianfanficsAuthorStoriesPage2Html;
    }
    if (url.startsWith(`${STORY_BASE}/htmx/profile/123479/stories`)) {
      return asianfanficsAuthorStoriesHtml;
    }
    if (url.startsWith(`${STORY_BASE}/htmx/browse/en/tag/romance`)) {
      return asianfanficsTagResultsHtml;
    }
    return undefined;
  });
  const source = createAsianfanficsSource(transport);

  const author = await source.getAuthorWorks?.("YoungWoo17");
  expect(author?.items.map((item) => item.externalId)).toEqual(["1263675", "285387"]);
  expect(author?.items[0].id).toBe("asianfanfics:1263675");
  expect(author?.items[0].coverReferer).toBe("https://www.asianfanfics.com/");
  expect(author?.nextCursor).toBe("2");
  const authorPage2 = await source.getAuthorWorks?.("YoungWoo17", "2");
  expect(authorPage2?.items.map((item) => item.externalId)).toEqual(["347929", "337795"]);
  expect(authorPage2?.hasNext).toBe(false);
  expect(authorPage2?.nextCursor).toBeUndefined();

  const tag = await source.getTagWorks?.("romance");
  expect(tag?.items.map((item) => item.externalId)).toEqual(["1755748", "1798322"]);
  expect(tag?.nextCursor).toBe("2");
  await source.getTagWorks?.("romance", "2");

  expect(urls(requests)).toEqual([
    profileUrl,
    `${STORY_BASE}/htmx/profile/123479/stories?page=1`,
    `${STORY_BASE}/htmx/profile/123479/stories?page=2`,
    `${STORY_BASE}/htmx/browse/en/tag/romance?page=1&rating=g`,
    `${STORY_BASE}/htmx/browse/en/tag/romance?page=2&rating=g`,
  ]);
});

test("AsianFanfics adapter loads htmx chapter bodies, joins pages, and rejects unavailable text", async () => {
  const chapterUrl = `${STORY_BASE}/story/view/285387/1`;
  const chapterFragmentUrl = `${STORY_BASE}${asianfanficsChapterFragmentPath}`;
  const imageChapterUrl = `${STORY_BASE}/story/view/539157/2`;
  const imageFragmentUrl = `${STORY_BASE}${asianfanficsImageChapterFragmentPath}`;

  const single = transportFor((url) => {
    if (url === chapterUrl) return asianfanficsChapterHtml;
    if (url === chapterFragmentUrl) return asianfanficsChapterFragmentHtml;
    return undefined;
  });
  const blocks = await createAsianfanficsSource(single.transport).getNovelContent?.("285387/1");

  expect(blocks?.length).toBe(9);
  expect(blocks?.[0].type).toBe("text");
  expect(urls(single.requests)).toEqual([chapterUrl, chapterFragmentUrl]);
  expect(single.requests[1].headers?.Referer).toBe(chapterUrl);

  const withImages = transportFor((url) => {
    if (url === imageChapterUrl) return asianfanficsImageChapterHtml;
    if (url === imageFragmentUrl) return asianfanficsImageChapterFragmentHtml;
    return undefined;
  });
  const imageBlocks = await createAsianfanficsSource(withImages.transport).getNovelContent?.(
    "539157/2",
  );
  expect(imageBlocks?.filter((block) => block.type === "image").length).toBe(50);
  expect(urls(withImages.requests)).toEqual([imageChapterUrl, imageFragmentUrl]);

  const paged = transportFor((url) => {
    if (url === chapterUrl) return asianfanficsPagedChapterHtml;
    if (url === chapterFragmentUrl) return asianfanficsChapterFragmentHtml;
    if (url === imageFragmentUrl) return asianfanficsImageChapterFragmentHtml;
    return undefined;
  });
  const pagedBlocks = await createAsianfanficsSource(paged.transport).getNovelContent?.(
    "285387/1",
  );
  expect(pagedBlocks?.length).toBe(116);
  expect(pagedBlocks?.filter((block) => block.type === "image").length).toBe(50);
  expect(urls(paged.requests)).toEqual([chapterUrl, chapterFragmentUrl, imageFragmentUrl]);

  const lockedUrl = `${STORY_BASE}/story/view/1793944/1`;
  const locked = transportFor((url) =>
    url === lockedUrl ? asianfanficsLockedChapterHtml : undefined,
  );
  let lockedError: unknown;
  try {
    await createAsianfanficsSource(locked.transport).getNovelContent?.("1793944/1");
  } catch (caught) {
    lockedError = caught;
  }
  expect(lockedError instanceof Error).toBe(true);
  expect((lockedError as Error).message).toBe(NOVEL_CONTENT_EMPTY);
  expect((lockedError as Error & { code?: string }).code).toBe(NOVEL_CONTENT_EMPTY);
  expect(urls(locked.requests)).toEqual([lockedUrl]);

  const missingBody = transportFor((url) =>
    url === chapterUrl ? asianfanficsChapterHtml : asianfanficsDescriptionHtml,
  );
  let missingError: unknown;
  try {
    await createAsianfanficsSource(missingBody.transport).getNovelContent?.("285387/1");
  } catch (caught) {
    missingError = caught;
  }
  expect(missingError instanceof Error).toBe(true);
  expect((missingError as Error).message).toBe(NOVEL_CONTENT_EMPTY);
  expect(urls(missingBody.requests)).toEqual([chapterUrl, chapterFragmentUrl]);
});
