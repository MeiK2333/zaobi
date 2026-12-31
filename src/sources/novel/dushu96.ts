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

const SITE_BASE = "https://www.96dushu.com";
const SEARCH_PATH = "/modules/article/search.php";

const DUSHU96_HEADERS: Record<string, string> = {
  "User-Agent": DEFAULT_USER_AGENT,
  Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
  "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8",
};

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  ensp: " ",
  emsp: " ",
  thinsp: " ",
  hellip: "…",
  mdash: "—",
  ndash: "–",
  ldquo: "“",
  rdquo: "”",
  lsquo: "‘",
  rsquo: "’",
  middot: "·",
  bull: "•",
  copy: "©",
  reg: "®",
  trade: "™",
  laquo: "«",
  raquo: "»",
  lsaquo: "‹",
  rsaquo: "›",
  deg: "°",
  plusmn: "±",
  times: "×",
  divide: "÷",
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

function safeDecodeUriComponent(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function resolveDushu96Url(raw?: string): string {
  if (!raw) return "";
  const trimmed = raw.trim();
  if (!trimmed) return "";
  if (trimmed.startsWith("//")) return `https:${trimmed}`;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `${SITE_BASE}${trimmed.startsWith("/") ? "" : "/"}${trimmed}`;
}

function pathOfHref(href: string): string | undefined {
  const trimmed = href.trim();
  if (!trimmed) return undefined;
  const absolute = trimmed.match(/^(?:https?:)?\/\/[^/]+(\/.*)?$/i);
  const path = absolute ? (absolute[1] ?? "/") : trimmed;
  const withoutQuery = path.split(/[?#]/, 1)[0];
  if (!withoutQuery.startsWith("/")) return `/${withoutQuery}`;
  return withoutQuery;
}

function bookIdFromHref(href: string): string | undefined {
  const path = pathOfHref(href);
  const match = path?.match(/^\/book\/(\d+)\/?$/);
  return match ? match[1] : undefined;
}

function parseStatus(raw: string): MediaItem["status"] {
  if (raw.includes("完本") || raw.includes("完结") || raw.includes("全本")) return "completed";
  if (raw.includes("连载")) return "ongoing";
  return "unknown";
}

function parseTimestamp(raw: string | undefined, now: number): number {
  if (!raw) return now;
  const match = raw.match(/(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (!match) return now;
  const month = match[2].padStart(2, "0");
  const day = match[3].padStart(2, "0");
  const value = Date.parse(`${match[1]}-${month}-${day}T00:00:00+08:00`);
  return Number.isFinite(value) ? value : now;
}

function parseMiniTags(fragment: string): NamedRef[] {
  const tags: NamedRef[] = [];
  for (const match of fragment.matchAll(
    /<a\b[^>]*class="[^"]*\brv-mini-tag\b[^"]*"[^>]*>([\s\S]*?)<\/a>/gi,
  )) {
    const href = extractAttr(openingTag(match[0]), "href") ?? "";
    const id = href.match(/\/tag\/(\d+)\/?/)?.[1];
    const name = cleanText(match[1]);
    if (!name || tags.some((tag) => tag.name === name)) continue;
    tags.push(id ? { id, name } : { name });
  }
  return tags;
}

function parseAuthors(meta: string, fallbackAuthor?: string): NamedRef[] {
  const anchor = meta.match(
    /作者[：:]\s*<a\b[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/i,
  );
  if (anchor) {
    const id = anchor[1].match(/\/author\/([^/?#"]+)/)?.[1];
    const name = cleanText(anchor[2]);
    if (name) {
      return [id ? { id: safeDecodeUriComponent(id), name } : { name }];
    }
  }

  const plain = meta.match(/作者[：:]\s*([^<]+)/i)?.[1];
  const name = cleanText(plain ?? fallbackAuthor ?? "");
  return name ? [{ name }] : [];
}

function metaBlock(card: string): string {
  return (
    card.match(
      /<div\b[^>]*class="[^"]*\brv-tag-meta\b[^"]*"[^>]*>([\s\S]*?)<\/div>/i,
    )?.[1] ?? ""
  );
}

/** Parse the book cards shared by category, search, tag, and author pages. */
export function parseDushu96TagCardsHtml(
  html: string,
  now = Date.now(),
  fallbackAuthor?: string,
): MediaItem[] {
  const items: MediaItem[] = [];
  const seen = new Set<string>();
  const cardRe = /<article\b[^>]*class="[^"]*\brv-tag-card\b[^"]*"[^>]*>([\s\S]*?)<\/article>/gi;

  for (const match of html.matchAll(cardRe)) {
    const card = match[1];
    const titleBlock = card.match(
      /<h[1-6]\b[^>]*class="[^"]*\brv-tag-book-title\b[^"]*"[^>]*>([\s\S]*?)<\/h[1-6]>/i,
    )?.[1];
    const titleAnchor = titleBlock?.match(/<a\b[^>]*>([\s\S]*?)<\/a>/i);
    if (!titleAnchor) continue;
    const href = extractAttr(openingTag(titleAnchor[0]), "href") ?? "";
    const externalId = bookIdFromHref(href);
    if (!externalId || seen.has(externalId)) continue;
    const title = cleanText(titleAnchor[1]);
    if (!title) continue;
    seen.add(externalId);

    const imgTag = card.match(/<img\b[^>]*>/i)?.[0] ?? "";
    const coverRaw =
      extractAttr(imgTag, "data-src") ?? extractAttr(imgTag, "src");
    const meta = metaBlock(card);
    const summary = card.match(
      /<p\b[^>]*class="[^"]*\brv-tag-desc\b[^"]*"[^>]*>([\s\S]*?)<\/p>/i,
    )?.[1];
    const date = cleanText(meta).match(/(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/)?.[0];

    items.push({
      id: `dushu96:${externalId}`,
      sourceId: "dushu96",
      externalId,
      kind: "novel",
      title,
      coverUrl: resolveDushu96Url(coverRaw),
      coverReferer: `${SITE_BASE}/`,
      authors: parseAuthors(meta, fallbackAuthor),
      tags: parseMiniTags(meta),
      summary: summary ? cleanText(summary) || undefined : undefined,
      status: parseStatus(cleanText(meta)),
      updatedAt: parseTimestamp(date, now),
    });
  }

  return items;
}

/** Parse the ranking cards used by the site's Top 50 popularity and rating lists. */
export function parseDushu96RankCardsHtml(html: string, now = Date.now()): MediaItem[] {
  const items: MediaItem[] = [];
  const seen = new Set<string>();
  const cardRe = /<article\b[^>]*class="[^"]*\brv-rank-card\b[^"]*"[^>]*>([\s\S]*?)<\/article>/gi;

  for (const match of html.matchAll(cardRe)) {
    const card = match[1];
    const titleBlock = card.match(
      /<h[1-6]\b[^>]*class="[^"]*\brv-rank-book-title\b[^"]*"[^>]*>([\s\S]*?)<\/h[1-6]>/i,
    )?.[1];
    const titleAnchor = titleBlock?.match(/<a\b[^>]*>([\s\S]*?)<\/a>/i);
    if (!titleAnchor) continue;
    const href = extractAttr(openingTag(titleAnchor[0]), "href") ?? "";
    const externalId = bookIdFromHref(href);
    if (!externalId || seen.has(externalId)) continue;
    const title = cleanText(titleAnchor[1]);
    if (!title) continue;
    seen.add(externalId);

    const imgTag = card.match(/<img\b[^>]*>/i)?.[0] ?? "";
    const coverRaw =
      extractAttr(imgTag, "data-src") ?? extractAttr(imgTag, "src");
    const meta = metaBlock(card);
    const summary = card.match(
      /<p\b[^>]*class="[^"]*\brv-rank-intro\b[^"]*"[^>]*>([\s\S]*?)<\/p>/i,
    )?.[1];
    const date = cleanText(meta).match(/(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/)?.[0];

    items.push({
      id: `dushu96:${externalId}`,
      sourceId: "dushu96",
      externalId,
      kind: "novel",
      title,
      coverUrl: resolveDushu96Url(coverRaw),
      coverReferer: `${SITE_BASE}/`,
      authors: parseAuthors(meta),
      tags: parseMiniTags(meta),
      summary: summary ? cleanText(summary) || undefined : undefined,
      status: parseStatus(cleanText(meta)),
      updatedAt: parseTimestamp(date, now),
    });
  }

  return items;
}

/** The site labels its pagination as `<span>current/total</span>`. */
export function parseDushu96PageCount(html: string): number | undefined {
  const block = html.match(
    /<div\b[^>]*class="[^"]*\bpagelink\b[^"]*"[^>]*>([\s\S]*?)<\/div>/i,
  )?.[1];
  if (!block) return undefined;
  const label = block.match(
    /<span\b[^>]*>\s*\d+\s*\/\s*(\d+)\s*<\/span>/i,
  );
  if (!label) return undefined;
  const total = Number.parseInt(label[1], 10);
  return Number.isFinite(total) && total > 0 ? total : undefined;
}

function extractJsonArrayAfter(html: string, marker: string): string | undefined {
  const markerStart = html.indexOf(marker);
  if (markerStart < 0) return undefined;
  const bracketStart = html.indexOf("[", markerStart + marker.length);
  if (bracketStart < 0) return undefined;

  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let index = bracketStart; index < html.length; index++) {
    const char = html[index];
    if (inString) {
      if (escaped) escaped = false;
      else if (char === "\\") escaped = true;
      else if (char === '"') inString = false;
      continue;
    }
    if (char === '"') inString = true;
    else if (char === "[") depth++;
    else if (char === "]") {
      depth--;
      if (depth === 0) return html.slice(bracketStart, index + 1);
    }
  }
  return undefined;
}

function addChapter(
  chapters: Chapter[],
  seen: Set<string>,
  mediaId: string,
  bookId: string,
  chapterId: string,
  rawTitle: string,
): void {
  const id = chapterId.trim();
  if (!id) return;
  const externalId = `${bookId}/${id}`;
  if (seen.has(externalId)) return;
  const title = cleanText(rawTitle);
  if (!title) return;
  seen.add(externalId);
  chapters.push({
    id: `${mediaId}:${externalId}`,
    mediaId,
    externalId,
    index: chapters.length,
    title,
  });
}

function parseDushu96ChaptersHtml(html: string, bookId: string, mediaId: string): Chapter[] {
  const chapters: Chapter[] = [];
  const seen = new Set<string>();

  const allJson = extractJsonArrayAfter(html, "__ALL_CHAPTERS__");
  if (allJson) {
    try {
      const parsed: unknown = JSON.parse(allJson);
      if (Array.isArray(parsed)) {
        for (const entry of parsed) {
          if (!Array.isArray(entry) || entry.length < 2) continue;
          const chapterId = String(entry[0] ?? "");
          const title = typeof entry[1] === "string" ? entry[1] : String(entry[1] ?? "");
          addChapter(chapters, seen, mediaId, bookId, chapterId, title);
        }
      }
    } catch {
      // Fall through to the static list when the embedded catalog is malformed.
    }
  }

  if (chapters.length > 0) return chapters;

  const listBlock =
    html.match(
      /<ul\b[^>]*\bid="chapterList"[^>]*>([\s\S]*?)<\/ul>/i,
    )?.[1] ??
    html.match(
      /<ul\b[^>]*class="[^"]*\bchaw_c\b[^"]*"[^>]*>([\s\S]*?)<\/ul>/i,
    )?.[1] ??
    "";
  const chapterRe = new RegExp(
    `<a\\b[^>]*href="[^"]*/book/${bookId}/(\\d+)\\.html"[^>]*>([\\s\\S]*?)</a>`,
    "gi",
  );
  for (const match of listBlock.matchAll(chapterRe)) {
    addChapter(chapters, seen, mediaId, bookId, match[1], match[2]);
  }

  return chapters;
}

export interface ParsedDushu96Detail {
  item: MediaItem;
  chapters: Chapter[];
}

export function parseDushu96DetailHtml(
  html: string,
  externalId: string,
  now = Date.now(),
): ParsedDushu96Detail {
  const bookId = externalId.trim().replace(/^\/+|\/+$/g, "");
  const mediaId = `dushu96:${bookId}`;

  const titleNode =
    html.match(
      /<div\b[^>]*class="[^"]*\bd_title\b[^"]*"[^>]*>[\s\S]*?<h1\b[^>]*>([\s\S]*?)<\/h1>/i,
    )?.[1] ??
    html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i)?.[1] ??
    "";
  const title = cleanText(titleNode);

  const bookImageBlock =
    html.match(/<div\b[^>]*id="bookimg"[^>]*>([\s\S]*?)<\/div>/i)?.[1] ?? "";
  const imgTag =
    bookImageBlock.match(/<img\b[^>]*>/i)?.[0] ??
    html.match(/<img\b[^>]*>/i)?.[0] ??
    "";
  const coverRaw =
    extractAttr(imgTag, "data-src") ?? extractAttr(imgTag, "src");

  const authorBlock =
    html.match(
      /作者[：:]\s*<\/strong>\s*<span\b[^>]*>([\s\S]*?)<\/span>/i,
    )?.[1] ?? "";
  const authorAnchor = authorBlock.match(
    /<a\b[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/i,
  );
  const authorName = cleanText(authorAnchor?.[2] ?? authorBlock);
  const authorIdMatch = authorAnchor?.[1].match(/\/author\/([^/?#"]+)/);
  const authors: NamedRef[] = authorName
    ? [
        authorIdMatch
          ? { id: safeDecodeUriComponent(authorIdMatch[1]), name: authorName }
          : { name: authorName },
      ]
    : [];

  const statusRaw =
    html.match(
      /状态[：:]\s*<\/strong>\s*<span\b[^>]*>([\s\S]*?)<\/span>/i,
    )?.[1] ?? "";
  const updatedRaw =
    html.match(
      /更新[：:]\s*<\/strong>\s*<span\b[^>]*>([\s\S]*?)<\/span>/i,
    )?.[1] ?? "";

  const tags: NamedRef[] = [];
  const tagBlock =
    html.match(
      /<div\b[^>]*class="[^"]*\bbook_tags_row\b[^"]*"[^>]*>([\s\S]*?)<\/div>/i,
    )?.[1] ?? "";
  for (const match of tagBlock.matchAll(/<a\b[^>]*>([\s\S]*?)<\/a>/gi)) {
    const href = extractAttr(openingTag(match[0]), "href") ?? "";
    const id = href.match(/\/tag\/(\d+)\/?/)?.[1];
    const name = cleanText(match[1]);
    if (!name || tags.some((tag) => tag.name === name)) continue;
    tags.push(id ? { id, name } : { name });
  }

  const introBody =
    html.match(
      /<div\b[^>]*class="[^"]*\brv-bookintro-body\b[^"]*"[^>]*>([\s\S]*?)<\/div>/i,
    )?.[1] ??
    html.match(/<div\b[^>]*id="bookintro"[^>]*>([\s\S]*?)<\/div>/i)?.[1] ??
    "";
  const summary = cleanText(introBody);

  return {
    item: {
      id: mediaId,
      sourceId: "dushu96",
      externalId: bookId,
      kind: "novel",
      title,
      coverUrl: resolveDushu96Url(coverRaw),
      coverReferer: `${SITE_BASE}/`,
      authors,
      tags,
      summary: summary || undefined,
      status: parseStatus(cleanText(statusRaw)),
      updatedAt: parseTimestamp(cleanText(updatedRaw), now),
    },
    chapters: parseDushu96ChaptersHtml(html, bookId, mediaId),
  };
}

function contentBlock(html: string): string | undefined {
  const direct = html.match(
    /<div\b[^>]*id="content"[^>]*>([\s\S]*?)<\/div>/i,
  )?.[1];
  if (direct !== undefined) return direct;

  const start = html.search(/<div\b[^>]*id="TextContent"[^>]*>/i);
  if (start < 0) return undefined;
  const rest = html.slice(start);
  const end = rest.search(
    /<div\b[^>]*id="chap_down"|<div\b[^>]*class="[^"]*\bmlfy_page\b/i,
  );
  return end >= 0 ? rest.slice(0, end) : rest;
}

function isPageOrSiteLine(line: string): boolean {
  if (/^第\s*[（(]?\s*\d+\s*\/\s*\d+\s*[）)]?\s*页?$/.test(line)) return true;
  if (/96读书网|96dushu\.com/i.test(line)) return true;
  if (/^[（(]?本章完[）)]?$/.test(line)) return true;
  return /请收藏本站|请记住本站|最新网址|发布地址|无弹窗|天才一秒记住|本章未完|点击下一页继续阅读|手机用户请浏览/.test(
    line,
  );
}

/** Extract reader paragraphs and remove page labels, scripts, ads, and site hints. */
export function parseDushu96ContentHtml(html: string): NovelBlock[] {
  const block = contentBlock(html);
  if (!block) return [];

  const withoutUi = block
    .replace(/<script\b[\s\S]*?<\/script>/gi, "")
    .replace(/<style\b[\s\S]*?<\/style>/gi, "")
    .replace(/<svg\b[\s\S]*?<\/svg>/gi, "")
    .replace(/<iframe\b[\s\S]*?<\/iframe>/gi, "")
    .replace(/<ins\b[\s\S]*?<\/ins>/gi, "");

  const text = decodeHtmlEntities(
    withoutUi
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/(?:p|div|li|dd|dt)>/gi, "\n")
      .replace(/<[^>]*>/g, ""),
  )
    .replace(/\r\n?/g, "\n")
    .replace(/\u00a0/g, " ");

  return text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !isPageOrSiteLine(line))
    .map((line) => ({ type: "text" as const, text: line }));
}

function emptyContentError(): Error {
  const error = new Error(NOVEL_CONTENT_EMPTY) as Error & { code: string };
  error.code = NOVEL_CONTENT_EMPTY;
  return error;
}

type FetchResponse = Awaited<ReturnType<HttpTransport["fetch"]>>;

function isChallengeHtml(html: string): boolean {
  return (
    /<title>\s*Just a moment\.\.\.<\/title>/i.test(html) ||
    /Enable JavaScript and cookies to continue/i.test(html) ||
    /cf-chl/i.test(html)
  );
}

function shouldRetry(response: FetchResponse): boolean {
  return (
    response.status === 403 ||
    response.status === 429 ||
    response.status >= 500 ||
    isChallengeHtml(response.bodyText)
  );
}

function pageNumber(cursor?: string): number {
  if (!cursor) return 1;
  const parsed = Number.parseInt(cursor, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 1;
}

export function createDushu96Source(
  transport: HttpTransport = nativeHttpTransport,
): SourceAdapter {
  async function fetchPage(
    url: string,
    referer = `${SITE_BASE}/`,
  ): Promise<{ url: string; bodyText: string }> {
    let last: FetchResponse | undefined;
    for (let attempt = 0; attempt < 2; attempt++) {
      const response = await transport.fetch({
        url,
        method: "GET",
        headers: { ...DUSHU96_HEADERS, Referer: referer },
        timeoutMs: 15_000,
      });
      if (
        response.status >= 200 &&
        response.status < 300 &&
        !isChallengeHtml(response.bodyText)
      ) {
        return { url: response.url, bodyText: response.bodyText };
      }
      last = response;
      // Cloudflare occasionally serves a challenge to a healthy request; retry it once.
      if (attempt === 0 && shouldRetry(response)) continue;
      break;
    }

    if (last && isChallengeHtml(last.bodyText)) {
      throw new Error(`Blocked by an anti-bot challenge from ${url}`);
    }
    if (!last) {
      throw new Error(`HTTP status unavailable from ${url}`);
    }
    throw httpStatusError(last.status, url);
  }

  function listPage(
    html: string,
    page: number,
  ): PageResult<MediaItem> {
    const items = parseDushu96TagCardsHtml(html);
    const total = parseDushu96PageCount(html);
    const hasNext = total !== undefined ? page < total : false;
    return {
      items,
      hasNext,
      nextCursor: hasNext ? String(page + 1) : undefined,
    };
  }

  function rankingPage(html: string): PageResult<MediaItem> {
    return {
      items: parseDushu96RankCardsHtml(html),
      hasNext: false,
    };
  }

  async function searchPage(
    keyword: string,
    cursor?: string,
  ): Promise<PageResult<MediaItem>> {
    const page = pageNumber(cursor);
    const url =
      `${SITE_BASE}${SEARCH_PATH}?searchkey=${encodeURIComponent(keyword)}` +
      `&searchtype=keywords&page=${page}`;
    const response = await fetchPage(url, `${SITE_BASE}/`);

    // An exact title match redirects to the book detail page and returns one result.
    const bookPath = pathOfHref(response.url);
    const bookMatch = bookPath?.match(/^\/book\/(\d+)\/?$/);
    if (bookMatch) {
      const detail = parseDushu96DetailHtml(response.bodyText, bookMatch[1]);
      return {
        items: detail.item.title ? [detail.item] : [],
        hasNext: false,
      };
    }

    return listPage(response.bodyText, page);
  }

  return {
    id: "dushu96",
    name: "96读书",
    kinds: ["novel"] as readonly MediaKind[],
    defaultReferer: `${SITE_BASE}/`,
    // 热评热议榜 and 口碑高分榜 are the site's two real reader-driven rankings.
    browseTabs: ["popular", "recommended"],

    async discover(_kind, tab, cursor) {
      const page = pageNumber(cursor);
      if (page > 1) return { items: [], hasNext: false };
      const url =
        tab === "recommended"
          ? `${SITE_BASE}/paihang/pingfen/`
          : `${SITE_BASE}/paihang/reping/`;
      const { bodyText } = await fetchPage(url);
      return rankingPage(bodyText);
    },

    async search(_kind, query, cursor) {
      const keyword = query.trim();
      if (!keyword) return { items: [], hasNext: false };
      return searchPage(keyword, cursor);
    },

    async getDetail(externalId): Promise<MediaDetailResult> {
      const bookId = externalId.trim().replace(/^\/+|\/+$/g, "");
      if (!/^\d+$/.test(bookId)) {
        throw new Error(`Invalid dushu96 book id: ${externalId}`);
      }
      const { bodyText } = await fetchPage(`${SITE_BASE}/book/${bookId}/`);
      const parsed = parseDushu96DetailHtml(bodyText, bookId);
      return { item: parsed.item, chapters: parsed.chapters };
    },

    async getNovelContent(chapterExternalId) {
      const chapterPath = chapterExternalId.trim().replace(/^\/+|\/+$/g, "");
      const parts = chapterPath.split("/");
      if (parts.length !== 2 || !/^\d+$/.test(parts[0]) || !/^\d+$/.test(parts[1])) {
        throw new Error(`Invalid dushu96 chapter id: ${chapterExternalId}`);
      }
      const [bookId, chapterId] = parts;
      const url = `${SITE_BASE}/book/${bookId}/${chapterId}.html`;
      const { bodyText } = await fetchPage(url, `${SITE_BASE}/book/${bookId}/`);
      const blocks = parseDushu96ContentHtml(bodyText);
      if (blocks.length === 0) throw emptyContentError();
      return blocks;
    },

    async getAuthorWorks(authorId, cursor) {
      const id = authorId.trim();
      if (!id) return { items: [], hasNext: false };
      const page = pageNumber(cursor);
      try {
        const url =
          page > 1
            ? `${SITE_BASE}/author/${encodeURIComponent(id)}/${page}.html`
            : `${SITE_BASE}/author/${encodeURIComponent(id)}/`;
        const { bodyText } = await fetchPage(url);
        const authorName = cleanText(
          bodyText.match(
            /<h1\b[^>]*class="[^"]*\brv-tag-h1\b[^"]*"[^>]*>([\s\S]*?)<\/h1>/i,
          )?.[1] ?? "",
        );
        const items = parseDushu96TagCardsHtml(
          bodyText,
          Date.now(),
          authorName || safeDecodeUriComponent(id),
        );
        const total = parseDushu96PageCount(bodyText);
        const hasNext = total !== undefined && page < total;
        return {
          items,
          hasNext,
          nextCursor: hasNext ? String(page + 1) : undefined,
        };
      } catch {
        // Some authors (for example 佚名) have no author page; the site's keyword
        // search also matches authors, so use it as the real fallback listing.
        return searchPage(id, cursor);
      }
    },

    async getTagWorks(tag, cursor) {
      const id = tag.trim().replace(/^#+\s*/, "");
      if (!id) return { items: [], hasNext: false };
      const page = pageNumber(cursor);
      const url =
        page > 1
          ? `${SITE_BASE}/tag/${encodeURIComponent(id)}/${page}.html`
          : `${SITE_BASE}/tag/${encodeURIComponent(id)}/`;
      const { bodyText } = await fetchPage(
        url,
        `${SITE_BASE}/tag/${encodeURIComponent(id)}/`,
      );
      return listPage(bodyText, page);
    },
  };
}
