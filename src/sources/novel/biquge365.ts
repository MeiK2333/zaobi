import type { Chapter, MediaItem, MediaKind, NamedRef, NovelBlock } from "../../core/types";
import {
  DEFAULT_USER_AGENT,
  NOVEL_CONTENT_EMPTY,
  httpStatusError,
  nativeHttpTransport,
  type HttpTransport,
  type MediaDetailResult,
  type PageResult,
  type SourceAdapter,
} from "../types";

const SITE_BASE = "https://www.biquge365.net";
const SOURCE_ID = "biquge365";
const PAGE_SIZE = 16;
const MAX_SORT_PAGES = 10_000;

const BIQUGE365_HEADERS: Record<string, string> = {
  "User-Agent": DEFAULT_USER_AGENT,
  Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
  "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8",
};

/** The eight navigable category pages under `/sort/{id}_1/`. */
const CATEGORY_NAMES: Record<string, string> = {
  "1": "玄幻魔法",
  "2": "仙侠修真",
  "3": "都市言情",
  "4": "网游动漫",
  "5": "科幻小说",
  "6": "恐怖灵异",
  "7": "历史军事",
  "8": "其他类型",
};

const CATEGORY_IDS: Record<string, string> = {
  玄幻魔法: "1",
  仙侠修真: "2",
  都市言情: "3",
  网游动漫: "4",
  科幻小说: "5",
  恐怖灵异: "6",
  历史军事: "7",
  其他小说: "8",
  其他类型: "8",
};

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  hellip: "…",
  mdash: "—",
  ndash: "–",
  ldquo: "“",
  rdquo: "”",
  lsquo: "‘",
  rsquo: "’",
  middot: "·",
  copy: "©",
  reg: "®",
  trade: "™",
};

function decodeHtmlEntities(raw: string): string {
  return raw
    .replace(/&#x([0-9a-f]+);/gi, (match, hex: string) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : match;
    })
    .replace(/&#(\d+);/g, (match, decimal: string) => {
      const code = Number.parseInt(decimal, 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : match;
    })
    .replace(/&([a-z][a-z0-9]+);/gi, (match, name: string) => {
      return NAMED_ENTITIES[name.toLowerCase()] ?? match;
    });
}

function cleanText(raw: string): string {
  return decodeHtmlEntities(raw.replace(/<[^>]*>/g, " "))
    .replace(/\u00a0/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Convert a chapter text block to reader lines while dropping page labels and site hints. */
function htmlToReaderLines(raw: string): string[] {
  const withoutUi = raw
    .replace(/<script\b[\s\S]*?<\/script>/gi, "")
    .replace(/<style\b[\s\S]*?<\/style>/gi, "")
    .replace(/<svg\b[\s\S]*?<\/svg>/gi, "");

  const text = decodeHtmlEntities(
    withoutUi
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/(?:p|div|li)>/gi, "\n")
      .replace(/<[^>]*>/g, ""),
  )
    .replace(/\r\n?/g, "\n")
    .replace(/\u00a0/g, " ");

  return text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .filter((line) => !/^第[（(]?\s*\d+\s*\/\s*\d+\s*[）)]?页$/.test(line))
    .filter(
      (line) =>
        !/(?:一秒记住|请记住本站|请记住本书|本站所有小说|最新网址|手机用户请浏览|本章未完|点击下一页|无弹窗|biquge365\.net)/.test(
          line,
        ),
    );
}

function extractAttr(tag: string, name: string): string | undefined {
  const doubleQuoted = tag.match(new RegExp(`\\b${name}\\s*=\\s*"([^"]*)"`, "i"));
  if (doubleQuoted?.[1] !== undefined) return decodeHtmlEntities(doubleQuoted[1]);
  const singleQuoted = tag.match(new RegExp(`\\b${name}\\s*=\\s*'([^']*)'`, "i"));
  if (singleQuoted?.[1] !== undefined) return decodeHtmlEntities(singleQuoted[1]);
  return undefined;
}

function openingTag(fragment: string): string {
  const end = fragment.indexOf(">");
  return end >= 0 ? fragment.slice(0, end + 1) : fragment;
}

function resolveSiteUrl(raw?: string): string {
  if (!raw) return "";
  const trimmed = raw.trim();
  if (!trimmed) return "";
  if (trimmed.startsWith("//")) return `https:${trimmed}`;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `${SITE_BASE}${trimmed.startsWith("/") ? "" : "/"}${trimmed}`;
}

function safeDecodeUriComponent(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function firstAnchor(fragment: string | undefined): { href: string; inner: string } | undefined {
  if (!fragment) return undefined;
  const match = fragment.match(/<a\b[^>]*>([\s\S]*?)<\/a>/i);
  if (!match) return undefined;
  return { href: extractAttr(openingTag(match[0]), "href") ?? "", inner: match[1] };
}

function bookIdFromHref(href: string): string | undefined {
  const match = href.match(/\/book\/(\d+)\/?(?:[?#]|$)/);
  return match?.[1];
}

function chapterPathFromHref(href: string): string | undefined {
  const match = href.match(/\/chapter\/(\d+)\/(\d+)\.html/);
  return match ? `${match[1]}/${match[2]}` : undefined;
}

function parseStatus(raw: string): MediaItem["status"] {
  if (raw.includes("完结") || raw.includes("完本")) return "completed";
  if (raw.includes("连载")) return "ongoing";
  return "unknown";
}

function parseTimestamp(raw: string | undefined, now: number): number {
  if (!raw) return now;
  const full = raw.match(
    /(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/,
  );
  if (full) {
    const month = full[2].padStart(2, "0");
    const day = full[3].padStart(2, "0");
    const hour = (full[4] ?? "0").padStart(2, "0");
    const minute = (full[5] ?? "0").padStart(2, "0");
    const second = (full[6] ?? "0").padStart(2, "0");
    const value = Date.parse(`${full[1]}-${month}-${day}T${hour}:${minute}:${second}+08:00`);
    return Number.isFinite(value) ? value : now;
  }

  const monthDay = raw.match(/(\d{1,2})-(\d{1,2})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
  if (!monthDay) return now;
  const year = new Date(now + 8 * 60 * 60 * 1000).getUTCFullYear();
  const month = monthDay[1].padStart(2, "0");
  const day = monthDay[2].padStart(2, "0");
  const hour = (monthDay[3] ?? "0").padStart(2, "0");
  const minute = (monthDay[4] ?? "0").padStart(2, "0");
  const second = (monthDay[5] ?? "0").padStart(2, "0");
  let value = Date.parse(`${year}-${month}-${day}T${hour}:${minute}:${second}+08:00`);
  if (!Number.isFinite(value)) return now;
  // Listing pages omit the year; a date far in the future belongs to last year.
  if (value > now + 24 * 60 * 60 * 1000) {
    value = Date.parse(
      `${year - 1}-${month}-${day}T${hour}:${minute}:${second}+08:00`,
    );
  }
  return Number.isFinite(value) ? value : now;
}

function classBlock(html: string, className: string): string | undefined {
  return html.match(
    new RegExp(
      `<ul\\b[^>]*class="[^"]*\\b${className}\\b[^"]*"[^>]*>([\\s\\S]*?)<\\/ul>`,
      "i",
    ),
  )?.[1];
}

function blockAfterHeading(html: string, heading: string): string | undefined {
  const escaped = heading.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const headingMatch = new RegExp(`<h2\\b[^>]*>\\s*${escaped}\\s*</h2>`, "i").exec(html);
  if (!headingMatch) return undefined;
  const after = html.slice(headingMatch.index + headingMatch[0].length);
  return after.match(/<ul\b[^>]*>([\s\S]*?)<\/ul>/i)?.[0];
}

/**
 * Parse book cards shared by search results, author pages, category pages, and home rankings.
 * The site omits covers in these lists, so only detail pages carry a cover URL.
 */
export function parseBiquge365CardsHtml(html: string, now = Date.now()): MediaItem[] {
  const items: MediaItem[] = [];
  const seen = new Set<string>();

  for (const match of html.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/gi)) {
    const card = match[1];
    const nameBlock = card.match(
      /<span\b[^>]*class="[^"]*\bname\b[^"]*"[^>]*>([\s\S]*?)<\/span>/i,
    )?.[1];
    let anchor = firstAnchor(nameBlock);
    if (!anchor) {
      const bookLink = card.match(/<a\b[^>]*href="[^"]*\/book\/\d+\/?"[^>]*>([\s\S]*?)<\/a>/i);
      if (!bookLink) continue;
      anchor = { href: extractAttr(openingTag(bookLink[0]), "href") ?? "", inner: bookLink[1] };
    }
    const externalId = bookIdFromHref(anchor.href);
    if (!externalId || seen.has(externalId)) continue;

    const title = cleanText(anchor.inner).replace(/^《/, "").replace(/》$/, "").trim();
    if (!title) continue;
    seen.add(externalId);

    const authorBlock = card.match(
      /<span\b[^>]*class="[^"]*\bzuo\b[^"]*"[^>]*>([\s\S]*?)<\/span>/i,
    )?.[1];
    const authorName = authorBlock ? cleanText(authorBlock) : "";
    const authorHref = authorBlock ? firstAnchor(authorBlock)?.href : undefined;
    const authorId = authorHref?.match(/\/author\/([^/?#]+)/)?.[1];
    const authors: NamedRef[] = authorName
      ? [
          {
            ...(authorId ? { id: safeDecodeUriComponent(authorId) } : {}),
            name: authorName,
          },
        ]
      : [];

    const categoryBlock = card.match(
      /<span\b[^>]*class="[^"]*\blei\b[^"]*"[^>]*>([\s\S]*?)<\/span>/i,
    )?.[1];
    const categoryName = categoryBlock
      ? cleanText(categoryBlock).replace(/^\[/, "").replace(/\]$/, "").trim()
      : "";
    const categoryHref = categoryBlock ? firstAnchor(categoryBlock)?.href : undefined;
    const categoryId =
      categoryHref?.match(/\/sort\/(\d+)_\d+\//)?.[1] ?? CATEGORY_IDS[categoryName];
    const tags: NamedRef[] = categoryName
      ? [
          {
            ...(categoryId ? { id: categoryId } : {}),
            name: categoryName,
          },
        ]
      : [];

    const imgTag = card.match(/<img\b[^>]*>/i)?.[0] ?? "";
    const coverRaw =
      extractAttr(imgTag, "data-original") ??
      extractAttr(imgTag, "data-src") ??
      extractAttr(imgTag, "src");
    const timeBlock = card.match(
      /<span\b[^>]*class="[^"]*\btime\b[^"]*"[^>]*>([\s\S]*?)<\/span>/i,
    )?.[1];
    const updatedRaw = timeBlock ? cleanText(timeBlock) : undefined;

    items.push({
      id: `${SOURCE_ID}:${externalId}`,
      sourceId: SOURCE_ID,
      externalId,
      kind: "novel",
      title,
      coverUrl: resolveSiteUrl(coverRaw),
      coverReferer: `${SITE_BASE}/`,
      authors,
      tags,
      status: "unknown",
      updatedAt: parseTimestamp(updatedRaw, now),
    });
  }

  return items;
}

export function parseBiquge365SearchListHtml(html: string, now = Date.now()): MediaItem[] {
  const block = classBlock(html, "search");
  return block ? parseBiquge365CardsHtml(block, now) : [];
}

export function parseBiquge365AuthorListHtml(html: string, now = Date.now()): MediaItem[] {
  const block = classBlock(html, "author");
  return block ? parseBiquge365CardsHtml(block, now) : [];
}

export function parseBiquge365SortListHtml(html: string, now = Date.now()): MediaItem[] {
  const block = classBlock(html, "gengxin");
  return block ? parseBiquge365CardsHtml(block, now) : [];
}

export function parseBiquge365PageCount(html: string): number | undefined {
  const match = html.match(/第\s*\d+\s*\/\s*(\d+)\s*页/);
  if (!match) return undefined;
  const total = Number.parseInt(match[1], 10);
  return Number.isFinite(total) && total > 0 ? total : undefined;
}

function parseChapterAnchors(
  block: string,
  mediaId: string,
  bookId: string,
): Chapter[] {
  const chapters: Chapter[] = [];
  const seen = new Set<string>();
  for (const match of block.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/gi)) {
    const anchor = firstAnchor(match[1]);
    if (!anchor) continue;
    const externalId = chapterPathFromHref(anchor.href);
    if (!externalId || seen.has(externalId)) continue;
    const [chapterBookId] = externalId.split("/");
    if (chapterBookId !== bookId) continue;
    const title = cleanText(anchor.inner);
    if (!title) continue;
    seen.add(externalId);
    chapters.push({
      id: `${mediaId}:${externalId}`,
      mediaId,
      externalId,
      index: chapters.length,
      title,
    });
  }
  return chapters;
}

function reverseWithStableIndexes(chapters: Chapter[]): Chapter[] {
  return [...chapters].reverse().map((chapter, index) => ({ ...chapter, index }));
}

/** Parse the complete catalog on `/newbook/{id}/`; the "latest chapters" block is ignored. */
export function parseBiquge365ChaptersHtml(
  html: string,
  mediaId: string,
  bookId: string,
): Chapter[] {
  const block = classBlock(html, "info");
  if (!block) return [];
  return parseChapterAnchors(block, mediaId, bookId);
}

function parseFallbackChaptersHtml(html: string, mediaId: string, bookId: string): Chapter[] {
  const block = classBlock(html, "newchapter");
  if (!block) return [];
  // The detail page lists its newest chapters first; reverse them into reading order.
  return reverseWithStableIndexes(parseChapterAnchors(block, mediaId, bookId));
}

export interface ParsedBiquge365Detail {
  item: MediaItem;
  fallbackChapters: Chapter[];
}

export function parseBiquge365DetailHtml(
  html: string,
  bookId: string,
  now = Date.now(),
): ParsedBiquge365Detail {
  const mediaId = `${SOURCE_ID}:${bookId}`;
  const title = cleanText(html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i)?.[1] ?? "");

  const coverBlock = html.match(
    /<div\b[^>]*class="zhutu"[^>]*>([\s\S]*?)<\/div>/i,
  )?.[1];
  const coverTag = coverBlock?.match(/<img\b[^>]*>/i)?.[0] ?? "";
  const coverRaw =
    extractAttr(coverTag, "data-original") ??
    extractAttr(coverTag, "data-src") ??
    extractAttr(coverTag, "src");

  const authorMatch = html.match(
    /作者[：:]\s*<a\b[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/i,
  );
  const authorName = authorMatch ? cleanText(authorMatch[2]) : "";
  const authorPath = authorMatch?.[1].match(/\/author\/([^/?#]+)/)?.[1];
  const authors: NamedRef[] = authorName
    ? [
        {
          ...(authorPath ? { id: safeDecodeUriComponent(authorPath) } : {}),
          name: authorName,
        },
      ]
    : [];

  const typeRaw = cleanText(html.match(/类型[：:]\s*([^<]+)/i)?.[1] ?? "");
  const breadcrumb = html.match(
    /<div\b[^>]*class="weizhi"[^>]*>([\s\S]*?)<\/div>/i,
  )?.[1];
  const categoryAnchor = breadcrumb?.match(
    /<a\b[^>]*href="[^"]*\/sort\/(\d+)_\d+\/?"[^>]*>([\s\S]*?)<\/a>/i,
  );
  const categoryName = categoryAnchor
    ? cleanText(categoryAnchor[2])
    : typeRaw;
  const categoryId =
    categoryAnchor?.[1] ?? CATEGORY_IDS[categoryName];
  const tags: NamedRef[] = categoryName
    ? [
        {
          ...(categoryId ? { id: categoryId } : {}),
          name: categoryName,
        },
      ]
    : [];

  const statusRaw = cleanText(html.match(/状态[：:]\s*([^<]+)/i)?.[1] ?? "");
  const updatedRaw = cleanText(html.match(/更新时间[：:]\s*([^<]+)/i)?.[1] ?? "");
  const summaryRaw = html.match(/<div\b[^>]*class="x3"[^>]*>([\s\S]*?)<\/div>/i)?.[1];
  let summary = summaryRaw ? cleanText(summaryRaw).replace(/^简介[：:]\s*/, "") : "";
  summary = summary.trim();

  return {
    item: {
      id: mediaId,
      sourceId: SOURCE_ID,
      externalId: bookId,
      kind: "novel",
      title,
      coverUrl: resolveSiteUrl(coverRaw),
      coverReferer: `${SITE_BASE}/`,
      authors,
      tags,
      summary: summary || undefined,
      status: parseStatus(statusRaw),
      updatedAt: parseTimestamp(updatedRaw, now),
    },
    fallbackChapters: parseFallbackChaptersHtml(html, mediaId, bookId),
  };
}

/** Split the chapter text block into reader blocks while dropping the site's ad line. */
export function parseBiquge365ContentHtml(html: string): NovelBlock[] {
  const block = html.match(
    /<div\b[^>]*\bid="txt"[^>]*>([\s\S]*?)<\/div>/i,
  )?.[1];
  if (!block) return [];
  const withoutAd = block.replace(
    /<p\b[^>]*style="[^"]*font-weight\s*:\s*bold[^"]*"[^>]*>[\s\S]*?<\/p>/gi,
    "",
  );
  return htmlToReaderLines(withoutAd).map((line) => ({ type: "text" as const, text: line }));
}

function emptyContentError(): Error {
  const error = new Error(NOVEL_CONTENT_EMPTY) as Error & { code: string };
  error.code = NOVEL_CONTENT_EMPTY;
  return error;
}

function pageNumber(cursor?: string): number {
  if (!cursor) return 1;
  const parsed = Number.parseInt(cursor, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 1;
}

function resolveCategory(tag: string): { id: string; name: string } | undefined {
  const cleaned = tag.trim().replace(/^\[/, "").replace(/\]$/, "");
  if (!cleaned) return undefined;
  if (/^\d+$/.test(cleaned)) {
    const name = CATEGORY_NAMES[cleaned];
    return name ? { id: cleaned, name } : undefined;
  }
  const id = CATEGORY_IDS[cleaned];
  return id ? { id, name: CATEGORY_NAMES[id] } : undefined;
}

export function createBiquge365Source(
  transport: HttpTransport = nativeHttpTransport,
): SourceAdapter {
  async function fetchHtml(url: string, referer = `${SITE_BASE}/`): Promise<string> {
    const response = await transport.fetch({
      url,
      method: "GET",
      headers: { ...BIQUGE365_HEADERS, Referer: referer },
      timeoutMs: 15_000,
    });
    if (response.status < 200 || response.status >= 300) {
      throw httpStatusError(response.status, url);
    }
    return response.bodyText;
  }

  async function searchHtml(keyword: string): Promise<string> {
    const response = await transport.fetch({
      url: `${SITE_BASE}/s.php`,
      method: "POST",
      headers: {
        ...BIQUGE365_HEADERS,
        "Content-Type": "application/x-www-form-urlencoded",
        Referer: `${SITE_BASE}/`,
      },
      body: `type=articlename&s=${encodeURIComponent(keyword)}&submit=`,
      timeoutMs: 15_000,
    });
    if (response.status < 200 || response.status >= 300) {
      throw httpStatusError(response.status, `${SITE_BASE}/s.php`);
    }
    return response.bodyText;
  }

  return {
    id: SOURCE_ID,
    name: "笔趣阁365",
    kinds: ["novel"] as readonly MediaKind[],
    defaultReferer: `${SITE_BASE}/`,
    // The site has no standalone ranking pages and BrowseTab has no category values, so these
    // tabs map to the real ranking blocks on the home page. Category pages are exposed through
    // getTagWorks, and search has no sort control.
    browseTabs: ["popular", "recommended", "updated"],

    async discover(_kind, tab, cursor) {
      // The home-page ranking blocks are not paginated.
      if (cursor) return { items: [], hasNext: false };
      const html = await fetchHtml(`${SITE_BASE}/`);
      const heading =
        tab === "recommended"
          ? "推荐榜单"
          : tab === "updated"
            ? "最近更新"
            : "点击排行";
      const block = blockAfterHeading(html, heading);
      return {
        items: block ? parseBiquge365CardsHtml(block) : [],
        hasNext: false,
      };
    },

    async search(_kind, query, cursor, _order) {
      const keyword = query.trim();
      // Search returns every match on one page and has no sort control.
      if (!keyword || cursor) return { items: [], hasNext: false };
      return {
        items: parseBiquge365SearchListHtml(await searchHtml(keyword)),
        hasNext: false,
      };
    },

    async getDetail(externalId): Promise<MediaDetailResult> {
      const bookId = externalId.trim().replace(/^\/+|\/+$/g, "");
      if (!/^\d+$/.test(bookId)) {
        throw new Error(`Invalid biquge365 book id: ${externalId}`);
      }
      const detailUrl = `${SITE_BASE}/book/${bookId}/`;
      const detailHtml = await fetchHtml(detailUrl);
      const parsed = parseBiquge365DetailHtml(detailHtml, bookId);

      let chapters = parsed.fallbackChapters;
      try {
        const catalogUrl = `${SITE_BASE}/newbook/${bookId}/`;
        const catalogHtml = await fetchHtml(catalogUrl, detailUrl);
        const catalog = parseBiquge365ChaptersHtml(catalogHtml, parsed.item.id, bookId);
        if (catalog.length > 0) chapters = catalog;
      } catch {
        // Keep the latest chapters embedded in the detail page when the full catalog fails.
      }
      return { item: parsed.item, chapters };
    },

    async getNovelContent(chapterExternalId) {
      const path = chapterExternalId.trim().replace(/^\/+|\/+$/g, "");
      const match = path.match(/^(\d+)\/(\d+)$/);
      if (!match) {
        throw new Error(`Invalid biquge365 chapter id: ${chapterExternalId}`);
      }
      const bookId = match[1];
      const chapterId = match[2];
      const html = await fetchHtml(
        `${SITE_BASE}/chapter/${bookId}/${chapterId}.html`,
        `${SITE_BASE}/book/${bookId}/`,
      );
      const blocks = parseBiquge365ContentHtml(html);
      if (blocks.length === 0) throw emptyContentError();
      return blocks;
    },

    async getAuthorWorks(authorId, cursor) {
      // Author pages list all works on one page.
      if (cursor) return { items: [], hasNext: false };
      const name = authorId.trim();
      if (!name) return { items: [], hasNext: false };
      const html = await fetchHtml(`${SITE_BASE}/author/${encodeURIComponent(name)}`);
      return { items: parseBiquge365AuthorListHtml(html), hasNext: false };
    },

    async getTagWorks(tag, cursor) {
      const category = resolveCategory(tag);
      if (!category) return { items: [], hasNext: false };
      const page = pageNumber(cursor);
      if (page > MAX_SORT_PAGES) return { items: [], hasNext: false };
      const html = await fetchHtml(`${SITE_BASE}/sort/${category.id}_${page}/`);
      const items = parseBiquge365SortListHtml(html).map((item) => ({
        ...item,
        tags: item.tags.length > 0 ? item.tags : [{ id: category.id, name: category.name }],
      }));
      const total = parseBiquge365PageCount(html);
      const hasNext = total !== undefined ? page < total : items.length >= PAGE_SIZE;
      return {
        items,
        hasNext,
        nextCursor: hasNext ? String(page + 1) : undefined,
      };
    },
  };
}
