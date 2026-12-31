import { expect, test } from "nsh/test";
import {
  AO3_ADULT_CONTENT,
  createAo3Source,
  parseAo3ContentHtml,
  parseAo3DetailHtml,
  parseAo3ListHtml,
  parseAo3NavigateChaptersHtml,
} from "./src/sources/novel/ao3";
import { NOVEL_CONTENT_EMPTY } from "./src/sources/types";
import type { HttpTransport, SearchOrder } from "./src/sources/types";
import {
  ao3AdultWarningHtml,
  ao3ChapterNotesHtml,
  ao3CompleteWorkCardHtml,
  ao3NavigateHtml,
  ao3PagyPaginationHtml,
  ao3SearchCardHtml,
  ao3SearchPaginationHtml,
  ao3SingleWorkHtml,
  ao3WorkDetailHtml,
} from "./test/ao3.fixtures";

const FIXED_NOW = Date.parse("2026-12-31T17:00:00+08:00");

const cardsHtml =
  `<ol class="work index group">` + ao3SearchCardHtml + ao3CompleteWorkCardHtml + `</ol>`;
const searchPageHtml = cardsHtml + ao3SearchPaginationHtml;
const pagedListPageHtml = cardsHtml + ao3PagyPaginationHtml;

interface CapturedRequest {
  url: string;
  headers?: Record<string, string> | null;
}

function transportFor(bodyFor: (url: string) => string | undefined): {
  transport: HttpTransport;
  requested: string[];
  requests: CapturedRequest[];
} {
  const requested: string[] = [];
  const requests: CapturedRequest[] = [];
  return {
    requested,
    requests,
    transport: {
      async fetch(req) {
        requested.push(req.url);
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

type ErrorWithCode = Error & { code?: string };

async function captureError(run: () => Promise<unknown>): Promise<ErrorWithCode> {
  try {
    await run();
  } catch (error) {
    return error instanceof Error ? (error as ErrorWithCode) : new Error(String(error));
  }
  throw new Error("Expected the call to fail");
}

test("AO3 list parsing maps real search cards, status, tags, and dates", () => {
  const items = parseAo3ListHtml(cardsHtml, FIXED_NOW);

  expect(items.length).toBe(2);
  const ongoing = items[0];
  const complete = items[1];

  expect(ongoing.id).toBe("ao3:97880056");
  expect(ongoing.sourceId).toBe("ao3");
  expect(ongoing.kind).toBe("novel");
  expect(ongoing.title).toBe("Cats have nine lives");
  expect(ongoing.coverUrl).toBe("");
  expect(ongoing.authors).toEqual([
    {
      id: "/users/Gods_favourite_idiot/pseuds/Gods_favourite_idiot/works",
      name: "Gods_favourite_idiot",
    },
    {
      id: "/users/MapleShade_13/pseuds/MapleShade_13/works",
      name: "MapleShade_13",
    },
  ]);
  expect(ongoing.tags.map((tag) => tag.name)).toEqual([
    "Warriors - Erin Hunter",
    "Creator Chose Not To Use Archive Warnings",
    "Graphic Depictions Of Violence",
    "Major Character Death",
    "Firestar (Warriors)",
    "Graystripe (Warriors)",
    "Tigerclaw (Warriors)",
    "ThunderClan (Warriors)",
    "Alternate Universe - Time Travel",
    "Crack Treated Seriously",
    "no AI use",
  ]);
  expect(ongoing.tags[0].id).toBe("/tags/Warriors%20-%20Erin%20Hunter/works");
  expect(ongoing.summary?.startsWith("After Forest of secrets")).toBe(true);
  expect(ongoing.summary).toContain("kill him nine times");
  expect(ongoing.status).toBe("ongoing");
  expect(ongoing.updatedAt).toBe(Date.UTC(2026, 11, 31));

  expect(complete.title).toBe("Not Yet Dead");
  expect(complete.authors).toEqual([
    { id: "/users/jenndubya/pseuds/jenndubya/works", name: "jenndubya" },
  ]);
  expect(complete.tags.map((tag) => tag.name)).toEqual([
    "Dark Angel",
    "Creator Chose Not To Use Archive Warnings",
    "Max Guevara",
    "Fanvids",
    "Character Study",
    "Video Format: Streaming",
  ]);
  expect(complete.summary).toBe("Cats have nine lives, and a human with cat DNA is no exception.");
  expect(complete.status).toBe("completed");
  // The visible 03 Jul 2010 date is used; the card's updated_at comment is only a cache timestamp.
  expect(complete.updatedAt).toBe(Date.UTC(2010, 6, 3));
});

test("AO3 duplicate cards are removed within a work list", () => {
  const duplicateList = `<ol class="work index group">${ao3SearchCardHtml}${ao3SearchCardHtml}</ol>`;
  const items = parseAo3ListHtml(duplicateList, FIXED_NOW);

  expect(items.length).toBe(1);
  expect(items[0].externalId).toBe("97880056");
});

test("AO3 detail parsing maps work metadata, summary, tags, and the chapter select", () => {
  const parsed = parseAo3DetailHtml(ao3WorkDetailHtml, "97880056", FIXED_NOW);

  expect(parsed.item.id).toBe("ao3:97880056");
  expect(parsed.item.title).toBe("Cats have nine lives");
  expect(parsed.item.coverUrl).toBe("");
  expect(parsed.item.authors).toEqual([
    {
      id: "/users/Gods_favourite_idiot/pseuds/Gods_favourite_idiot/works",
      name: "Gods_favourite_idiot",
    },
    {
      id: "/users/MapleShade_13/pseuds/MapleShade_13/works",
      name: "MapleShade_13",
    },
  ]);
  expect(parsed.item.tags.map((tag) => tag.name)).toEqual([
    "Warriors - Erin Hunter",
    "Teen And Up Audiences",
    "Creator Chose Not To Use Archive Warnings",
    "Graphic Depictions Of Violence",
    "Major Character Death",
    "ThunderClan (Warriors)",
    "Alternate Universe - Time Travel",
    "Crack Treated Seriously",
    "no AI use",
    "Firestar (Warriors)",
    "Graystripe (Warriors)",
    "Tigerclaw (Warriors)",
    "Gen",
  ]);
  expect(parsed.item.tags[0].id).toBe("/tags/Warriors%20-%20Erin%20Hunter/works");
  expect(parsed.item.summary?.startsWith("After Forest of secrets")).toBe(true);
  expect(parsed.item.summary).toContain("Desperately trying to find a way");
  expect(parsed.item.summary).not.toContain("This is a fic");
  expect(parsed.item.status).toBe("ongoing");
  expect(parsed.item.updatedAt).toBe(Date.UTC(2026, 11, 31));
  expect(parsed.chapterCount).toBe(3);
  expect(parsed.chapters.map((chapter) => chapter.externalId)).toEqual([
    "97880056/261944521",
    "97880056/264355316",
    "97880056/265317831",
  ]);
  expect(parsed.chapters.map((chapter) => chapter.title)).toEqual([
    "1. The end",
    "2. Chapter 2",
    "3. Second death",
  ]);
  expect(parsed.chapters.map((chapter) => chapter.index)).toEqual([0, 1, 2]);
});

test("AO3 navigate parsing returns the full chapter index", () => {
  const chapters = parseAo3NavigateChaptersHtml(ao3NavigateHtml, "97880056");

  expect(chapters.map((chapter) => chapter.externalId)).toEqual([
    "97880056/261944521",
    "97880056/264355316",
    "97880056/265317831",
  ]);
  expect(chapters.map((chapter) => chapter.title)).toEqual([
    "1. The end",
    "2. Drowning",
    "3. Second death",
  ]);
  expect(chapters.map((chapter) => chapter.index)).toEqual([0, 1, 2]);
  expect(chapters[0].id).toBe("ao3:97880056:97880056/261944521");
});

test("AO3 discover requests real browse sorts and pagination cursors", async () => {
  const { transport, requested } = transportFor(() => searchPageHtml);
  const source = createAo3Source(transport);

  const latest = await source.discover("novel", "latest");
  const updated = await source.discover("novel", "updated", "2");
  const popular = await source.discover("novel", "popular");

  expect(latest.items.length).toBe(2);
  expect(latest.hasNext).toBe(true);
  expect(latest.nextCursor).toBe("2");
  expect(updated.nextCursor).toBe("3");
  expect(popular.hasNext).toBe(true);
  expect(requested).toEqual([
    "https://archiveofourown.org/works/search?work_search%5Bsort_column%5D=created_at&work_search%5Bsort_direction%5D=desc&page=1",
    "https://archiveofourown.org/works/search?work_search%5Bsort_column%5D=revised_at&work_search%5Bsort_direction%5D=desc&page=2",
    "https://archiveofourown.org/works/search?work_search%5Bsort_column%5D=kudos_count&work_search%5Bsort_direction%5D=desc&page=1",
  ]);
  expect(source.browseTabs).toEqual(["latest", "updated", "popular"]);
});

test("AO3 search maps every declared real sort order and page cursor", async () => {
  const { transport, requested } = transportFor(() => searchPageHtml);
  const source = createAo3Source(transport);
  const expectedSorts: Record<SearchOrder, string> = {
    relevance: "",
    latest:
      "&work_search%5Bsort_column%5D=created_at&work_search%5Bsort_direction%5D=desc",
    updated:
      "&work_search%5Bsort_column%5D=revised_at&work_search%5Bsort_direction%5D=desc",
    oldest:
      "&work_search%5Bsort_column%5D=created_at&work_search%5Bsort_direction%5D=asc",
    popular:
      "&work_search%5Bsort_column%5D=kudos_count&work_search%5Bsort_direction%5D=desc",
    views: "&work_search%5Bsort_column%5D=hits&work_search%5Bsort_direction%5D=desc",
    favorites:
      "&work_search%5Bsort_column%5D=bookmarks_count&work_search%5Bsort_direction%5D=desc",
    length:
      "&work_search%5Bsort_column%5D=word_count&work_search%5Bsort_direction%5D=desc",
  };
  const orders = source.searchOrders ?? [];

  for (const order of orders) {
    await source.search("novel", "Cats have nine lives", "2", order);
  }

  expect(source.searchOrders).toEqual([
    "relevance",
    "latest",
    "updated",
    "oldest",
    "popular",
    "views",
    "favorites",
    "length",
  ]);
  expect(requested).toEqual(
    orders.map(
      (order) =>
        `https://archiveofourown.org/works/search?work_search%5Bquery%5D=Cats%20have%20nine%20lives${expectedSorts[order]}&page=2`,
    ),
  );
});

test("AO3 search defaults to relevance and handles a blank query without a request", async () => {
  const { transport, requested } = transportFor(() => searchPageHtml);
  const source = createAo3Source(transport);

  const result = await source.search("novel", "Cats have nine lives");
  const blank = await source.search("novel", "   ");

  expect(result.items.length).toBe(2);
  expect(result.nextCursor).toBe("2");
  expect(blank.items).toEqual([]);
  expect(blank.hasNext).toBe(false);
  expect(requested).toEqual([
    "https://archiveofourown.org/works/search?work_search%5Bquery%5D=Cats%20have%20nine%20lives&page=1",
  ]);
});

test("AO3 list pages without a next link end pagination", async () => {
  const { transport } = transportFor(() => cardsHtml);
  const source = createAo3Source(transport);

  const result = await source.discover("novel", "latest");

  expect(result.hasNext).toBe(false);
  expect(result.nextCursor).toBe(undefined);
});

test("AO3 author and tag works use the site's navigable pages and pagination", async () => {
  const { transport, requested } = transportFor(() => pagedListPageHtml);
  const source = createAo3Source(transport);

  const author = await source.getAuthorWorks?.(
    "/users/Gods_favourite_idiot/pseuds/Gods_favourite_idiot/works",
    "2",
  );
  const tag = await source.getTagWorks?.("/tags/Warriors%20-%20Erin%20Hunter/works");
  const namedTag = await source.getTagWorks?.("Warriors - Erin Hunter", "3");

  expect(author?.items.map((item) => item.title)).toEqual([
    "Cats have nine lives",
    "Not Yet Dead",
  ]);
  expect(author?.nextCursor).toBe("3");
  expect(tag?.items.length).toBe(2);
  expect(tag?.nextCursor).toBe("2");
  expect(namedTag?.nextCursor).toBe("4");
  expect(requested).toEqual([
    "https://archiveofourown.org/users/Gods_favourite_idiot/pseuds/Gods_favourite_idiot/works?page=2",
    "https://archiveofourown.org/tags/Warriors%20-%20Erin%20Hunter/works?page=1",
    "https://archiveofourown.org/tags/Warriors%20-%20Erin%20Hunter/works?page=3",
  ]);
});

test("AO3 detail fetches the full chapter index and deduplicates chapters", async () => {
  const { transport, requested } = transportFor((url) => {
    if (url.endsWith("/works/97880056/navigate")) return ao3NavigateHtml;
    if (url.endsWith("/works/97880056")) return ao3WorkDetailHtml;
    return undefined;
  });
  const source = createAo3Source(transport);

  const detail = await source.getDetail("97880056");

  expect(detail.item.title).toBe("Cats have nine lives");
  expect(detail.item.coverUrl).toBe("");
  expect(detail.chapters?.map((chapter) => chapter.externalId)).toEqual([
    "97880056/261944521",
    "97880056/264355316",
    "97880056/265317831",
  ]);
  expect(detail.chapters?.map((chapter) => chapter.title)).toEqual([
    "1. The end",
    "2. Drowning",
    "3. Second death",
  ]);
  expect(detail.chapters?.map((chapter) => chapter.index)).toEqual([0, 1, 2]);
  expect(requested).toEqual([
    "https://archiveofourown.org/works/97880056",
    "https://archiveofourown.org/works/97880056/navigate",
  ]);
});

test("AO3 detail keeps the work-page chapter select when the full index fails", async () => {
  const { transport, requested } = transportFor((url) =>
    url.endsWith("/works/97880056") ? ao3WorkDetailHtml : undefined,
  );
  const source = createAo3Source(transport);

  const detail = await source.getDetail("97880056");

  expect(detail.chapters?.map((chapter) => chapter.externalId)).toEqual([
    "97880056/261944521",
    "97880056/264355316",
    "97880056/265317831",
  ]);
  expect(detail.chapters?.map((chapter) => chapter.title)).toEqual([
    "1. The end",
    "2. Chapter 2",
    "3. Second death",
  ]);
  expect(requested).toEqual([
    "https://archiveofourown.org/works/97880056",
    "https://archiveofourown.org/works/97880056/navigate",
  ]);
});

test("AO3 detail reads the real chapter link when the chapter select is unavailable", async () => {
  const withoutSelect = ao3WorkDetailHtml.replace(
    /<select\b[^>]*\bid="selected_id"[^>]*>[\s\S]*?<\/select>/,
    "",
  );
  const { transport, requested } = transportFor((url) =>
    url.endsWith("/works/97880056") ? withoutSelect : undefined,
  );
  const source = createAo3Source(transport);

  const detail = await source.getDetail("97880056");

  expect(detail.chapters?.map((chapter) => chapter.externalId)).toEqual([
    "97880056/261944521",
  ]);
  expect(detail.chapters?.[0].title).toBe("Chapter 1: The end");
  expect(requested).toEqual([
    "https://archiveofourown.org/works/97880056",
    "https://archiveofourown.org/works/97880056/navigate",
  ]);
});

test("AO3 single-chapter work resolves one chapter and its real metadata", async () => {
  const { transport, requested } = transportFor((url) =>
    url.endsWith("/works/76008221") ? ao3SingleWorkHtml : undefined,
  );
  const source = createAo3Source(transport);

  const detail = await source.getDetail("76008221");

  expect(detail.item.id).toBe("ao3:76008221");
  expect(detail.item.title).toBe("please leave a message");
  expect(detail.item.authors).toEqual([
    { id: "/users/subcorax/pseuds/subcorax/works", name: "subcorax" },
  ]);
  expect(detail.item.status).toBe("completed");
  expect(detail.item.updatedAt).toBe(Date.UTC(2025, 11, 19));
  expect(detail.item.summary).toContain(
    "Does anyone have the number for Shane's girl from Boston?",
  );
  expect(detail.item.summary).toContain("Or: Ilya Rozanov is, apparently, one of the girls.");
  expect(detail.item.tags[0].name).toBe("Heated Rivalry (TV)");
  expect(detail.item.tags.map((tag) => tag.name)).toContain("M/M");
  expect(detail.item.tags.map((tag) => tag.name)).toContain("Shane Hollander/Ilya Rozanov");
  expect(detail.item.tags.find((tag) => tag.name === "M/M")?.id).toBe("/tags/M*s*M/works");
  expect(detail.chapters?.length).toBe(1);
  expect(detail.chapters?.[0].externalId).toBe("76008221");
  expect(detail.chapters?.[0].id).toBe("ao3:76008221:76008221");
  expect(detail.chapters?.[0].title).toBe("please leave a message");
  expect(requested).toEqual(["https://archiveofourown.org/works/76008221"]);
});

test("AO3 single-chapter content keeps work-skin text and drops work notes", async () => {
  const { transport, requested } = transportFor(() => ao3SingleWorkHtml);
  const source = createAo3Source(transport);

  const blocks = await source.getNovelContent?.("76008221");
  const text = (blocks ?? []).map((block) => (block.type === "text" ? block.text : "")).join("\n");

  expect(blocks && blocks.length > 0).toBe(true);
  expect(blocks?.[0]).toEqual({ type: "text", text: "MTL WAGs" });
  expect(text).toContain("Does anyone have the number for Shane's girl from Boston?");
  expect(text).toContain("what is this");
  expect(text).toContain("👎");
  expect(text).not.toContain("Translation into");
  expect(text).not.toContain("I am on tumblr");
  expect(text).not.toContain("Or: Ilya Rozanov is, apparently, one of the girls.");
  expect(blocks?.every((block) => block.type !== "text" || block.text.trim().length > 0)).toBe(true);
  expect(requested).toEqual(["https://archiveofourown.org/works/76008221"]);
});

test("AO3 chapter content returns paragraphs, separators, inline text, and chapter notes", async () => {
  const { transport, requested } = transportFor((url) => {
    if (url.endsWith("/works/97880056/chapters/261944521")) return ao3WorkDetailHtml;
    if (url.endsWith("/works/96849306/chapters/258857196")) return ao3ChapterNotesHtml;
    return undefined;
  });
  const source = createAo3Source(transport);

  const blocks = await source.getNovelContent?.("97880056/261944521");
  const text = (blocks ?? []).map((block) => (block.type === "text" ? block.text : "")).join("\n");

  expect(blocks?.[0]).toEqual({
    type: "text",
    text: "Fire was everywhere. It felt like the very air around him was burning.",
  });
  expect(text).toContain("* * *");
  expect(text).toContain("Fireheart gasped, opening his eyes.");
  expect(text).toContain("I’ve got no idea.” His friend replied.");
  expect(text).toContain(
    "There was a moment of silence between them, before a new voice spoke from somewhere behind the mist.",
  );
  expect(text).not.toContain("Chapter Text");
  expect(text).not.toContain("This is a fic written by two students");
  expect(text).not.toContain("About the Archive");
  expect(text).not.toContain("javascripts");
  expect(blocks?.every((block) => block.type !== "text" || block.text.trim().length > 0)).toBe(true);

  const noted = await source.getNovelContent?.("96849306/258857196");
  const notedText = (noted ?? [])
    .map((block) => (block.type === "text" ? block.text : ""))
    .join("\n");

  expect(noted?.[0]).toEqual({ type: "text", text: "Man look at those cats" });
  expect(notedText).toContain("CORVIDCLAN");
  expect(notedText).toContain("Home: Feathergate, in the Tall Tree Woods");
  expect(notedText).toContain("HONEYSTAR");
  expect(notedText).not.toContain("Notes:");
  expect(notedText).not.toContain("Chapter Text");
  expect(requested).toEqual([
    "https://archiveofourown.org/works/97880056/chapters/261944521",
    "https://archiveofourown.org/works/96849306/chapters/258857196",
  ]);
});

test("AO3 content reports a stable empty-content error", async () => {
  const { transport } = transportFor(() => "<html><body>error code: 502</body></html>");
  const source = createAo3Source(transport);

  const error = await captureError(
    () => source.getNovelContent?.("97880056/261944521") ?? Promise.resolve(),
  );

  expect(error instanceof Error).toBe(true);
  expect(error.message).toBe(NOVEL_CONTENT_EMPTY);
  expect(error.code).toBe(NOVEL_CONTENT_EMPTY);
});

test("AO3 adult confirmation pages stop with an explicit error and never confirm", async () => {
  const { transport, requested, requests } = transportFor(() => ao3AdultWarningHtml);
  const source = createAo3Source(transport);

  const detailError = await captureError(() => source.getDetail("99014091"));
  const contentError = await captureError(
    () => source.getNovelContent?.("99014091/261944521") ?? Promise.resolve(),
  );

  expect(detailError.message).not.toBe(NOVEL_CONTENT_EMPTY);
  expect(detailError.code).toBe(AO3_ADULT_CONTENT);
  expect(contentError.code).toBe(AO3_ADULT_CONTENT);
  expect(requested).toEqual([
    "https://archiveofourown.org/works/99014091",
    "https://archiveofourown.org/works/99014091/chapters/261944521",
  ]);
  expect(requested.some((url) => url.includes("view_adult"))).toBe(false);
  for (const request of requests) {
    for (const [name, value] of Object.entries(request.headers ?? {})) {
      expect(name.toLowerCase()).not.toBe("cookie");
      expect(value.toLowerCase()).not.toContain("view_adult");
    }
  }
});

test("AO3 follows adult confirmation only when the caller confirms", async () => {
  const { transport, requested, requests } = transportFor((url) => {
    if (!url.includes("view_adult=true")) return ao3AdultWarningHtml;
    if (url.includes("/navigate")) return ao3NavigateHtml;
    return ao3WorkDetailHtml;
  });
  const source = createAo3Source(transport);

  const detail = await source.getDetail("97880056", { adultContentConfirmed: true });

  expect(detail.item.title).toBe("Cats have nine lives");
  expect(detail.chapters?.map((chapter) => chapter.externalId)).toEqual([
    "97880056/261944521",
    "97880056/264355316",
    "97880056/265317831",
  ]);
  expect(requested).toEqual([
    "https://archiveofourown.org/works/97880056?view_adult=true",
    "https://archiveofourown.org/works/97880056/navigate?view_adult=true",
  ]);

  requested.length = 0;
  requests.length = 0;
  const blocks = await source.getNovelContent?.("97880056/261944521", {
    adultContentConfirmed: true,
  });

  expect(blocks && blocks.length > 0).toBe(true);
  expect(requested).toEqual([
    "https://archiveofourown.org/works/97880056/chapters/261944521?view_adult=true",
  ]);
  for (const request of requests) {
    for (const [name] of Object.entries(request.headers ?? {})) {
      expect(name.toLowerCase()).not.toBe("cookie");
    }
  }
});

test("AO3 keeps a confirmed detail after the work page redirects to its first chapter", async () => {
  const requested: string[] = [];
  const transport: HttpTransport = {
    async fetch(req) {
      requested.push(req.url);
      if (req.url === "https://archiveofourown.org/works/97880056?view_adult=true") {
        return {
          url: "https://archiveofourown.org/works/97880056/chapters/261944521",
          status: 200,
          headers: {},
          bodyText: ao3AdultWarningHtml,
        };
      }
      if (
        req.url ===
        "https://archiveofourown.org/works/97880056/chapters/261944521?view_adult=true"
      ) {
        return { url: req.url, status: 200, headers: {}, bodyText: ao3WorkDetailHtml };
      }
      if (req.url === "https://archiveofourown.org/works/97880056/navigate?view_adult=true") {
        return { url: req.url, status: 200, headers: {}, bodyText: ao3NavigateHtml };
      }
      return { url: req.url, status: 404, headers: {}, bodyText: "" };
    },
  };
  const source = createAo3Source(transport);

  const detail = await source.getDetail("97880056", { adultContentConfirmed: true });

  expect(detail.item.title).toBe("Cats have nine lives");
  expect(detail.chapters?.map((chapter) => chapter.externalId)).toEqual([
    "97880056/261944521",
    "97880056/264355316",
    "97880056/265317831",
  ]);
  expect(requested).toEqual([
    "https://archiveofourown.org/works/97880056?view_adult=true",
    "https://archiveofourown.org/works/97880056/chapters/261944521?view_adult=true",
    "https://archiveofourown.org/works/97880056/navigate?view_adult=true",
  ]);
});

test("AO3 rejects malformed work and chapter identifiers before requesting", async () => {
  const { transport, requested } = transportFor(() => ao3WorkDetailHtml);
  const source = createAo3Source(transport);

  const detailError = await captureError(() => source.getDetail("not-a-work"));
  const contentError = await captureError(
    () => source.getNovelContent?.("not/a/chapter") ?? Promise.resolve(),
  );

  expect(detailError.message).toContain("Invalid AO3 work id");
  expect(contentError.message).toContain("Invalid AO3 chapter id");
  expect(requested).toEqual([]);
});
