import type { Chapter, MediaItem, MediaKind, NamedRef, NovelBlock } from "../../core/types";
import {
  DEFAULT_USER_AGENT,
  NOVEL_CONTENT_EMPTY,
  httpStatusError,
  nativeHttpTransport,
  type BrowseTab,
  type HttpTransport,
  type MediaDetailResult,
  type PageResult,
  type SearchOrder,
  type SourceAdapter,
} from "../types";

const SITE_BASE = "https://www.asianfanfics.com";
const SITE_ORIGIN = `${SITE_BASE}/`;
const MAX_CONTENT_FRAGMENTS = 20;

const ASIANFANFICS_HEADERS: Record<string, string> = {
  "User-Agent": DEFAULT_USER_AGENT,
  Accept:
    "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
  "Accept-Language": "en-US,en;q=0.9",
};

/** Only these real site listings map onto the app's browse tabs. */
const BROWSE_SORTS: Record<string, string> = {
  latest: "latest",
  popular: "trending",
  recommended: "featured",
};
const BROWSE_TABS: readonly BrowseTab[] = ["latest", "popular", "recommended"];
const SEARCH_ORDERS: readonly SearchOrder[] = ["relevance", "latest"];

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

const MONTHS: Record<string, number> = {
  jan: 0,
  january: 0,
  feb: 1,
  february: 1,
  mar: 2,
  march: 2,
  apr: 3,
  april: 3,
  may: 4,
  jun: 5,
  june: 5,
  jul: 6,
  july: 6,
  aug: 7,
  august: 7,
  sep: 8,
  sept: 8,
  september: 8,
  oct: 9,
  october: 9,
  nov: 10,
  november: 10,
  dec: 11,
  december: 11,
};

const BLOCK_TAGS = new Set([
  "p",
  "div",
  "li",
  "ul",
  "ol",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "blockquote",
  "pre",
  "tr",
  "table",
  "section",
  "article",
  "figure",
  "figcaption",
  "dd",
  "dt",
  "dl",
  "hr",
]);

/** Site chrome that must never be presented as an authored chapter block. */
const SITE_NOTICE_PATTERNS: readonly RegExp[] = [
  /^please subscribe to read further chapters\.?$/i,
  /^this chapter is not publicly available\.?$/i,
  /^this content couldn't be loaded\.?(?:\s*refresh the page to try again\.?)?$/i,
  /^refresh the page to try again\.?$/i,
  /^please log in to read (?:further chapters|this chapter)\.?$/i,
  /^sign in to see every story\.?$/i,
];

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
  const doubleQuoted = tag.match(new RegExp(`\\s${name}\\s*=\\s*"([^"]*)"`, "i"));
  if (doubleQuoted?.[1] !== undefined) return decodeHtmlEntities(doubleQuoted[1]);
  const singleQuoted = tag.match(new RegExp(`\\s${name}\\s*=\\s*'([^']*)'`, "i"));
  if (singleQuoted?.[1] !== undefined) return decodeHtmlEntities(singleQuoted[1]);
  return undefined;
}

function openingTag(fragment: string): string {
  const end = fragment.indexOf(">");
  return end >= 0 ? fragment.slice(0, end + 1) : fragment;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function safeDecodeUriComponent(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function resolveSiteUrl(raw?: string): string {
  if (!raw) return "";
  const trimmed = raw.trim();
  if (!trimmed) return "";
  if (/^(?:data|javascript):/i.test(trimmed)) return "";
  if (trimmed.startsWith("//")) return `https:${trimmed}`;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed)) return "";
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

function storyIdFromHref(href: string): string | undefined {
  return pathOfHref(href)?.match(/^\/story\/view\/(\d+)(?:\/|$)/)?.[1];
}

function tagSlugFromHref(href: string): string | undefined {
  const slug = pathOfHref(href)?.match(/^\/browse\/tag\/([^/]+)\/?$/)?.[1];
  return slug ? safeDecodeUriComponent(slug) : undefined;
}

function usernameFromProfileHref(href: string): string | undefined {
  const username = pathOfHref(href)?.match(/^\/profile\/u\/([^/]+)(?:\/|$)/)?.[1];
  return username ? safeDecodeUriComponent(username) : undefined;
}

function firstAnchor(fragment: string | undefined): { href: string; inner: string } | undefined {
  if (!fragment) return undefined;
  const match = fragment.match(/<a\b[^>]*>([\s\S]*?)<\/a>/i);
  if (!match) return undefined;
  return { href: extractAttr(openingTag(match[0]), "href") ?? "", inner: match[1] };
}

function anchorParts(anchor: string): { href: string; inner: string } | undefined {
  const match = anchor.match(/^<a\b[^>]*>([\s\S]*)<\/a>$/i);
  if (!match) return undefined;
  return { href: extractAttr(openingTag(anchor), "href") ?? "", inner: match[1] };
}

/** Extract a div's inner HTML while accounting for nested divs and embedded scripts. */
function extractDivInnerById(html: string, id: string): string | undefined {
  const idPattern = escapeRegExp(id);
  const open = new RegExp(`<div\\b[^>]*\\bid\\s*=\\s*["']${idPattern}["'][^>]*>`, "i").exec(html);
  if (!open) return undefined;
  const start = open.index + open[0].length;
  let depth = 1;
  const token =
    /<script\b[\s\S]*?<\/script\s*>|<style\b[\s\S]*?<\/style\s*>|<!--[\s\S]*?-->|<div\b[^>]*>|<\/div\s*>/gi;
  token.lastIndex = start;
  let match = token.exec(html);
  while (match) {
    if (match[0].startsWith("<div")) {
      depth += 1;
    } else if (match[0].startsWith("</div")) {
      depth -= 1;
      if (depth === 0) return html.slice(start, match.index);
    }
    match = token.exec(html);
  }
  return undefined;
}

function htmxPaths(html: string): string[] {
  const paths: string[] = [];
  for (const match of html.matchAll(/<[a-z][a-z0-9-]*\b[^>]*>/gi)) {
    const path = extractAttr(match[0], "hx-get");
    if (path) paths.push(path.trim());
  }
  return paths;
}

function parseDateText(raw: string): number | undefined {
  const text = raw.trim();
  if (!text) return undefined;
  const iso = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T\s]([\s\S]+))?$/);
  if (iso) {
    if (iso[4]) {
      const parsed = Date.parse(text.replace(" ", "T"));
      if (Number.isFinite(parsed)) return parsed;
    }
    const value = Date.UTC(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]));
    return Number.isFinite(value) ? value : undefined;
  }

  const named = text.match(/^([A-Za-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})$/);
  if (named) {
    const month = MONTHS[named[1].toLowerCase()];
    if (month !== undefined) {
      const value = Date.UTC(Number(named[3]), month, Number(named[2]));
      return Number.isFinite(value) ? value : undefined;
    }
  }
  return undefined;
}

function parseTimeTag(tagHtml: string | undefined): number | undefined {
  if (!tagHtml) return undefined;
  const datetime = extractAttr(openingTag(tagHtml), "datetime");
  if (datetime) {
    const parsed = parseDateText(datetime);
    if (parsed !== undefined) return parsed;
  }
  const inner = tagHtml.replace(/^<time\b[^>]*>/i, "").replace(/<\/time>\s*$/i, "");
  return parseDateText(cleanText(inner));
}

function parseAuthorRefs(fragment: string): NamedRef[] {
  const authors: NamedRef[] = [];
  for (const match of fragment.matchAll(/<a\b[^>]*>[\s\S]*?<\/a>/gi)) {
    const parts = anchorParts(match[0]);
    if (!parts) continue;
    const username = usernameFromProfileHref(parts.href);
    if (!username) continue;
    if (authors.some((author) => author.id === username)) continue;
    const name = cleanText(parts.inner) || username;
    authors.push({ id: username, name });
  }
  return authors;
}

function parseTagRefs(fragment: string): NamedRef[] {
  const tags: NamedRef[] = [];
  for (const match of fragment.matchAll(/<a\b[^>]*>[\s\S]*?<\/a>/gi)) {
    const parts = anchorParts(match[0]);
    if (!parts) continue;
    const slug = tagSlugFromHref(parts.href);
    if (!slug) continue;
    if (tags.some((tag) => tag.id === slug)) continue;
    const name = cleanText(parts.inner) || slug;
    tags.push({ id: slug, name });
  }
  return tags;
}

function pageHasCompletedBadge(fragment: string): boolean {
  return /<span\b[^>]*>\s*Completed\s*<\/span>/i.test(fragment);
}

function parsePageNumber(cursor?: string): number {
  if (!cursor) return 1;
  const parsed = Number.parseInt(cursor, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 1;
}

function parseStoryCard(article: string, now: number): MediaItem | undefined {
  const heading = article.match(/<h3\b[^>]*>([\s\S]*?)<\/h3>/i)?.[1];
  const anchor = firstAnchor(heading);
  if (!anchor) return undefined;
  const externalId = storyIdFromHref(anchor.href);
  if (!externalId) return undefined;
  const title = cleanText(anchor.inner);
  if (!title) return undefined;

  const coverTag = article.match(/<img\b[^>]*>/i)?.[0] ?? "";
  const coverRaw =
    extractAttr(coverTag, "data-src") ||
    extractAttr(coverTag, "data-original") ||
    extractAttr(coverTag, "src");

  const summaryMatch = article.match(
    /<p\b[^>]*class="[^"]*\bline-clamp-2\b[^"]*"[^>]*>([\s\S]*?)<\/p>/i,
  );
  const summary = summaryMatch ? cleanText(summaryMatch[1]) : "";
  const timeTag = article.match(/<time\b[^>]*>[\s\S]*?<\/time>/i)?.[0];

  return {
    id: `asianfanfics:${externalId}`,
    sourceId: "asianfanfics",
    externalId,
    kind: "novel",
    title,
    coverUrl: resolveSiteUrl(coverRaw),
    coverReferer: SITE_ORIGIN,
    authors: parseAuthorRefs(article),
    tags: parseTagRefs(article),
    summary: summary || undefined,
    status: pageHasCompletedBadge(article) ? "completed" : "ongoing",
    updatedAt: parseTimeTag(timeTag) ?? now,
  };
}

/** Parse the story cards shared by rankings, search, tags, and author listings. */
export function parseAsianfanficsListHtml(html: string, now = Date.now()): MediaItem[] {
  const items: MediaItem[] = [];
  const seen = new Set<string>();

  for (const match of html.matchAll(/<article\b[^>]*>([\s\S]*?)<\/article>/gi)) {
    const item = parseStoryCard(match[0], now);
    if (!item || seen.has(item.externalId)) continue;
    seen.add(item.externalId);
    items.push(item);
  }

  return items;
}

/** Parse the current pagination state; list fragments always use `page=` links. */
export function parseAsianfanficsPageHasNext(html: string, page: number): boolean {
  for (const match of html.matchAll(/<nav\b[^>]*aria-label="([^"]*)"[^>]*>([\s\S]*?)<\/nav>/gi)) {
    if (!/pagination|search results pages/i.test(match[1])) continue;
    const block = decodeHtmlEntities(match[2]);
    let hasPageLinks = false;
    for (const link of block.matchAll(/[?&]page=(\d+)/g)) {
      hasPageLinks = true;
      if (Number.parseInt(link[1], 10) === page + 1) return true;
    }
    if (!hasPageLinks && />\s*Next(?:\s*[›»→])?\s*</i.test(block)) return true;
  }
  return false;
}

/**
 * Parse the table of contents. The full catalog is rendered on the story page
 * twice (sidebar and mobile sheet) and has no separate paginated catalog.
 */
export function parseAsianfanficsChaptersHtml(
  html: string,
  mediaId: string,
  storyId?: string,
): Chapter[] {
  const resolvedStoryId = storyId ?? mediaId.match(/^asianfanfics:(\d+)$/)?.[1];
  if (!resolvedStoryId) throw new Error(`Invalid asianfanfics media id: ${mediaId}`);

  const chapters: Chapter[] = [];
  const seen = new Set<string>();
  for (const match of html.matchAll(
    /<a\b[^>]*\bdata-toc-chapter\s*=\s*"(\d+)"[^>]*>([\s\S]*?)<\/a>/gi,
  )) {
    const chapterNumber = Number.parseInt(match[1], 10);
    if (!Number.isFinite(chapterNumber) || chapterNumber <= 0) continue;
    const externalId = `${resolvedStoryId}/${chapterNumber}`;
    if (seen.has(externalId)) continue;

    const href = extractAttr(openingTag(match[0]), "href");
    const hrefMatch = href
      ? pathOfHref(href)?.match(/^\/story\/view\/(\d+)\/(\d+)(?:\/|$)/)
      : undefined;
    if (hrefMatch && hrefMatch[1] !== resolvedStoryId) continue;
    if (hrefMatch && Number.parseInt(hrefMatch[2], 10) !== chapterNumber) continue;

    const inner = match[2];
    const truncate = inner.match(
      /<span\b[^>]*class="[^"]*\btruncate\b[^"]*"[^>]*>([\s\S]*?)<\/span>/i,
    )?.[1];
    let title = cleanText(truncate ?? "");
    if (!title) {
      const before = html.slice(Math.max(0, (match.index ?? 0) - 400), match.index);
      const rowTitle = [...before.matchAll(/data-title="([^"]*)"/g)].pop()?.[1];
      title = cleanText(rowTitle ?? "");
    }
    if (!title) title = `Chapter ${chapterNumber}`;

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

export interface ParsedAsianfanficsDetail {
  item: MediaItem;
  chapters: Chapter[];
  descriptionPath?: string;
}

export function parseAsianfanficsDetailHtml(
  html: string,
  externalId: string,
  now = Date.now(),
): ParsedAsianfanficsDetail {
  const storyId = externalId.trim().replace(/^\/+|\/+$/g, "");
  if (!/^\d+$/.test(storyId)) {
    throw new Error(`Invalid asianfanfics story id: ${externalId}`);
  }
  const mediaId = `asianfanfics:${storyId}`;

  const main = html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i)?.[1] ?? html;
  const header = main.match(/<header\b[^>]*>([\s\S]*?)<\/header>/i)?.[1] ?? main;
  const h1 = header.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i)?.[1] ?? "";
  const title = cleanText(h1.replace(/<span\b[^>]*>[\s\S]*?<\/span>/gi, ""));
  if (!title) throw new Error(`Could not parse asianfanfics story ${storyId}`);

  const coverTag = header.match(/<img\b[^>]*>/i)?.[0] ?? "";
  const coverRaw =
    extractAttr(coverTag, "data-src") ||
    extractAttr(coverTag, "data-original") ||
    extractAttr(coverTag, "src");

  const timeMatches = [...header.matchAll(/<time\b[^>]*>[\s\S]*?<\/time>/gi)];
  const updatedTime =
    header.match(/Updated\s*(<time\b[^>]*>[\s\S]*?<\/time>)/i)?.[1] ??
    timeMatches[timeMatches.length - 1]?.[0];

  const body = extractDivInnerById(html, "bodyText");
  const descriptionPath = body
    ? htmxPaths(body).find((path) => /^\/htmx\/story\/\d+\/[^/?#]+$/.test(path))
    : undefined;

  const item: MediaItem = {
    id: mediaId,
    sourceId: "asianfanfics",
    externalId: storyId,
    kind: "novel",
    title,
    coverUrl: resolveSiteUrl(coverRaw),
    coverReferer: SITE_ORIGIN,
    authors: parseAuthorRefs(header),
    tags: parseTagRefs(header),
    status: pageHasCompletedBadge(header) ? "completed" : "ongoing",
    updatedAt: parseTimeTag(updatedTime) ?? now,
  };

  return {
    item,
    chapters: parseAsianfanficsChaptersHtml(html, mediaId, storyId),
    descriptionPath,
  };
}

/** The story description is loaded from its own htmx fragment. */
export function parseAsianfanficsDescriptionHtml(html: string): string | undefined {
  const inner = extractDivInnerById(html, "story-description");
  if (inner === undefined) return undefined;
  const withoutUnsafe = inner
    .replace(/<script\b[\s\S]*?<\/script\s*>/gi, " ")
    .replace(/<style\b[\s\S]*?<\/style\s*>/gi, " ")
    .replace(/<iframe\b[\s\S]*?<\/iframe\s*>/gi, " ");
  const text = cleanText(withoutUnsafe);
  return text || undefined;
}

function isSiteNotice(text: string): boolean {
  return SITE_NOTICE_PATTERNS.some((pattern) => pattern.test(text));
}

function normaliseContentText(raw: string): string {
  return raw
    .replace(/\u00a0/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function contentImageBlocks(tagHtml: string, referer: string): NovelBlock | undefined {
  const raw =
    extractAttr(tagHtml, "data-src") ||
    extractAttr(tagHtml, "data-original") ||
    extractAttr(tagHtml, "src");
  const url = resolveSiteUrl(raw);
  if (!/^https?:\/\//i.test(url)) return undefined;
  return { type: "image", url, referer };
}

function contentBlocksFromRoot(root: string, referer: string): NovelBlock[] {
  const cleaned = root
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(
      /<(script|style|noscript|template|iframe|object|embed|form|svg|math|ins|button)\b[\s\S]*?<\/\1\s*>/gi,
      "",
    );

  const blocks: NovelBlock[] = [];
  let buffer = "";
  const flush = () => {
    const text = normaliseContentText(buffer);
    buffer = "";
    if (text && !isSiteNotice(text)) blocks.push({ type: "text", text });
  };

  for (const match of cleaned.matchAll(/<(\/?)([a-z][a-z0-9-]*)\b[^>]*>|([^<]+)/gi)) {
    if (match[3] !== undefined) {
      buffer += decodeHtmlEntities(match[3]);
      continue;
    }
    const closing = match[1] === "/";
    const tagName = (match[2] ?? "").toLowerCase();
    if (tagName === "br") {
      flush();
      continue;
    }
    if (tagName === "img" && !closing) {
      flush();
      const image = contentImageBlocks(match[0], referer);
      if (image) blocks.push(image);
      continue;
    }
    if (BLOCK_TAGS.has(tagName)) flush();
  }
  flush();
  return blocks;
}

/** Convert an htmx chapter-body fragment into reader blocks. */
export function parseAsianfanficsContentHtml(
  html: string,
  referer = SITE_ORIGIN,
): NovelBlock[] {
  const root = extractDivInnerById(html, "user-submitted-body");
  if (root === undefined) return [];
  return contentBlocksFromRoot(root, referer);
}

function parseChapterFragmentPaths(body: string): string[] {
  const paths: string[] = [];
  const seen = new Set<string>();
  for (const path of htmxPaths(body)) {
    if (!path.startsWith("/htmx/chapter/") || seen.has(path)) continue;
    seen.add(path);
    paths.push(path);
  }
  return paths;
}

function listPage(html: string, page: number): PageResult<MediaItem> {
  const items = parseAsianfanficsListHtml(html);
  const hasNext = parseAsianfanficsPageHasNext(html, page);
  return {
    items,
    hasNext,
    nextCursor: hasNext ? String(page + 1) : undefined,
  };
}

function emptyContentError(): Error {
  const error = new Error(NOVEL_CONTENT_EMPTY) as Error & { code: string };
  error.code = NOVEL_CONTENT_EMPTY;
  return error;
}

export function createAsianfanficsSource(
  transport: HttpTransport = nativeHttpTransport,
): SourceAdapter {
  const profileIds = new Map<string, string>();

  async function fetchHtml(url: string, referer = SITE_ORIGIN): Promise<string> {
    const response = await transport.fetch({
      url,
      method: "GET",
      headers: { ...ASIANFANFICS_HEADERS, Referer: referer },
      timeoutMs: 15_000,
    });
    if (response.status < 200 || response.status >= 300) {
      throw httpStatusError(response.status, url);
    }
    return response.bodyText;
  }

  async function profileIdFor(username: string): Promise<string> {
    const cached = profileIds.get(username);
    if (cached) return cached;
    const html = await fetchHtml(
      `${SITE_BASE}/profile/u/${encodeURIComponent(username)}`,
      SITE_ORIGIN,
    );
    const id = html.match(/\/htmx\/profile\/(\d+)\//)?.[1];
    if (!id) throw new Error(`Could not resolve asianfanfics author: ${username}`);
    profileIds.set(username, id);
    return id;
  }

  return {
    id: "asianfanfics",
    name: "AsianFanfics",
    kinds: ["novel"] as readonly MediaKind[],
    defaultReferer: SITE_ORIGIN,
    browseTabs: BROWSE_TABS,
    searchOrders: SEARCH_ORDERS,

    async discover(_kind, tab, cursor) {
      const sort = BROWSE_SORTS[tab] ?? "latest";
      const page = parsePageNumber(cursor);
      const url = `${SITE_BASE}/htmx/browse/en/${sort}?page=${page}&rating=g`;
      const html = await fetchHtml(url, `${SITE_BASE}/browse?rating=g`);
      return listPage(html, page);
    },

    async search(_kind, query, cursor, order) {
      const keyword = query.trim();
      // The site returns an empty result set for queries shorter than two characters.
      if (keyword.length < 2) return { items: [], hasNext: false };
      const page = parsePageNumber(cursor);
      const encoded = encodeURIComponent(keyword);
      const sort = order === "latest" ? "&sort=recent" : "";
      const url = `${SITE_BASE}/htmx/browse/search?q=${encoded}&page=${page}&rating=g${sort}`;
      const referer = `${SITE_BASE}/browse/search?q=${encoded}&rating=g${sort}`;
      const html = await fetchHtml(url, referer);
      return listPage(html, page);
    },

    async getDetail(externalId): Promise<MediaDetailResult> {
      const storyId = externalId.trim().replace(/^\/+|\/+$/g, "");
      if (!/^\d+$/.test(storyId)) {
        throw new Error(`Invalid asianfanfics story id: ${externalId}`);
      }
      const detailUrl = `${SITE_BASE}/story/view/${storyId}`;
      const detailHtml = await fetchHtml(detailUrl, SITE_ORIGIN);
      const parsed = parseAsianfanficsDetailHtml(detailHtml, storyId);

      if (parsed.descriptionPath) {
        try {
          const descriptionHtml = await fetchHtml(
            `${SITE_BASE}${parsed.descriptionPath}`,
            detailUrl,
          );
          const summary = parseAsianfanficsDescriptionHtml(descriptionHtml);
          if (summary) parsed.item.summary = summary;
        } catch {
          // The description is optional; keep the rest of the detail if it is unavailable.
        }
      }

      return { item: parsed.item, chapters: parsed.chapters };
    },

    async getNovelContent(chapterExternalId) {
      const match = chapterExternalId.trim().match(/^(\d+)\/(\d+)(?:\/.*)?$/);
      if (!match) {
        throw new Error(`Invalid asianfanfics chapter id: ${chapterExternalId}`);
      }
      const storyId = match[1];
      const chapterNumber = Number.parseInt(match[2], 10);
      if (!Number.isFinite(chapterNumber) || chapterNumber <= 0) {
        throw new Error(`Invalid asianfanfics chapter id: ${chapterExternalId}`);
      }

      const chapterUrl = `${SITE_BASE}/story/view/${storyId}/${chapterNumber}`;
      const chapterHtml = await fetchHtml(chapterUrl, `${SITE_BASE}/story/view/${storyId}`);
      const body = extractDivInnerById(chapterHtml, "bodyText");
      if (body === undefined) throw emptyContentError();

      const fragmentPaths = parseChapterFragmentPaths(body);
      const blocks: NovelBlock[] = [];
      if (fragmentPaths.length > 0) {
        if (fragmentPaths.length > MAX_CONTENT_FRAGMENTS) {
          throw new Error(`Unexpected asianfanfics content page count: ${fragmentPaths.length}`);
        }
        // A chapter normally has one body placeholder; merge any additional
        // placeholders in order so split chapters keep a single block stream.
        const fragments = await Promise.all(
          fragmentPaths.map((path) => fetchHtml(`${SITE_BASE}${path}`, chapterUrl)),
        );
        for (const fragment of fragments) {
          blocks.push(...parseAsianfanficsContentHtml(fragment, chapterUrl));
        }
      } else {
        blocks.push(...parseAsianfanficsContentHtml(body, chapterUrl));
      }

      if (blocks.length === 0) throw emptyContentError();
      return blocks;
    },

    async getAuthorWorks(authorId, cursor) {
      const username = authorId
        .trim()
        .replace(/^\/+|\/+$/g, "")
        .replace(/^profile\/u\//i, "")
        .replace(/^u\//i, "");
      if (!username) return { items: [], hasNext: false };
      const page = parsePageNumber(cursor);
      const profileId = await profileIdFor(username);
      const url = `${SITE_BASE}/htmx/profile/${profileId}/stories?page=${page}`;
      const html = await fetchHtml(
        url,
        `${SITE_BASE}/profile/u/${encodeURIComponent(username)}/stories`,
      );
      return listPage(html, page);
    },

    async getTagWorks(tag, cursor) {
      const slug = safeDecodeUriComponent(
        tag
          .trim()
          .replace(/^#/, "")
          .replace(/^\/browse\/tag\//i, "")
          .replace(/^\/+|\/+$/g, ""),
      );
      if (!slug) return { items: [], hasNext: false };
      const page = parsePageNumber(cursor);
      const encoded = encodeURIComponent(slug);
      const url = `${SITE_BASE}/htmx/browse/en/tag/${encoded}?page=${page}&rating=g`;
      const html = await fetchHtml(url, `${SITE_BASE}/browse/tag/${encoded}?rating=g`);
      return listPage(html, page);
    },
  };
}
