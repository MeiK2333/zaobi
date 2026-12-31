import type { Chapter, MediaItem, MediaKind, NamedRef, NovelBlock } from "../../core/types";
import {
  DEFAULT_USER_AGENT,
  NOVEL_CONTENT_EMPTY,
  httpStatusError,
  nativeHttpTransport,
  type HttpTransport,
  type MediaDetailResult,
  type PageResult,
  type SearchOrder,
  type SourceAdapter,
} from "../types";

const SITE_BASE = "https://www.royalroad.com";
const ACCESS_CACHE_TTL = 10 * 60 * 1000;

const ROYALROAD_HEADERS: Record<string, string> = {
  "User-Agent": DEFAULT_USER_AGENT,
  Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
  "Accept-Language": "en-US,en;q=0.9",
};

/** Real lists on royalroad.com; values are the `/fictions/<list>` slugs. */
const BROWSE_PATHS: Record<string, string> = {
  popular: "trending",
  latest: "new",
  weekly: "weekly-popular",
  updated: "latest-updates",
  rookie: "rising-stars",
  recommended: "hidden-gems",
};

const SEARCH_ORDER_FIELDS: Record<SearchOrder, { by: string; dir: "asc" | "desc" }> = {
  relevance: { by: "relevance", dir: "desc" },
  popular: { by: "popularity", dir: "desc" },
  latest: { by: "release_date", dir: "desc" },
  oldest: { by: "release_date", dir: "asc" },
  updated: { by: "last_update", dir: "desc" },
  views: { by: "views", dir: "desc" },
  favorites: { by: "followers", dir: "desc" },
  length: { by: "length", dir: "desc" },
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
  rsaquo: "»",
  lsaquo: "‹",
  raquo: "»",
  laquo: "«",
  rarr: "→",
  larr: "←",
  times: "×",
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

function resolveUrl(raw: string | undefined, base = SITE_BASE): string {
  if (!raw) return "";
  const trimmed = raw.trim();
  if (!trimmed) return "";
  if (trimmed.startsWith("//")) return `https:${trimmed}`;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (trimmed.startsWith("/")) return `${base}${trimmed}`;
  return `${base}/${trimmed}`;
}

function queryParam(href: string | undefined, name: string): string | undefined {
  if (!href) return undefined;
  const query = href.split("#", 1)[0]?.split("?", 2)[1];
  if (!query) return undefined;
  for (const part of query.split("&")) {
    const [key, value = ""] = part.split("=", 2);
    if (decodeURIComponent(key) === name) return decodeURIComponent(value.replace(/\+/g, " "));
  }
  return undefined;
}

interface ElementBlock {
  inner: string;
  end: number;
}

function elementBlock(html: string, startIndex: number, tag: string): ElementBlock | undefined {
  const openEnd = html.indexOf(">", startIndex);
  if (openEnd < 0) return undefined;
  const openRe = new RegExp(`<${tag}\\b`, "gi");
  const closeRe = new RegExp(`</${tag}\\s*>`, "gi");
  let depth = 1;
  let cursor = openEnd + 1;
  while (cursor < html.length) {
    openRe.lastIndex = cursor;
    closeRe.lastIndex = cursor;
    const nextOpen = openRe.exec(html);
    const nextClose = closeRe.exec(html);
    if (!nextClose) return undefined;
    if (nextOpen && nextOpen.index < nextClose.index) {
      depth += 1;
      cursor = nextOpen.index + nextOpen[0].length;
    } else {
      depth -= 1;
      if (depth === 0) {
        return { inner: html.slice(openEnd + 1, nextClose.index), end: nextClose.index + nextClose[0].length };
      }
      cursor = nextClose.index + nextClose[0].length;
    }
  }
  return undefined;
}

function allElementBlocks(
  html: string,
  tag: string,
  test: (cls: string, tagText: string) => boolean,
): string[] {
  const re = new RegExp(`<${tag}\\b[^>]*>`, "gi");
  const blocks: string[] = [];
  for (const match of html.matchAll(re)) {
    const cls = extractAttr(match[0], "class") ?? "";
    if (!test(cls, match[0])) continue;
    const block = elementBlock(html, match.index ?? 0, tag);
    if (block) blocks.push(block.inner);
  }
  return blocks;
}

function findElementBlock(
  html: string,
  tag: string,
  test: (cls: string, tagText: string) => boolean,
): ElementBlock | undefined {
  const re = new RegExp(`<${tag}\\b[^>]*>`, "gi");
  for (const match of html.matchAll(re)) {
    const cls = extractAttr(match[0], "class") ?? "";
    if (!test(cls, match[0])) continue;
    const block = elementBlock(html, match.index ?? 0, tag);
    if (block) return block;
  }
  return undefined;
}

function removeElementsByClass(
  html: string,
  tag: string,
  test: (cls: string) => boolean,
): string {
  const re = new RegExp(`<${tag}\\b[^>]*>`, "gi");
  let result = html;
  for (let guard = 0; guard < 50; guard += 1) {
    re.lastIndex = 0;
    let start = -1;
    for (const match of result.matchAll(re)) {
      const cls = extractAttr(match[0], "class") ?? "";
      if (test(cls)) {
        start = match.index ?? -1;
        break;
      }
    }
    if (start < 0) break;
    const block = elementBlock(result, start, tag);
    if (!block) break;
    result = result.slice(0, start) + result.slice(block.end);
  }
  return result;
}

const AD_CLASS = /(?:^|\s)(?:ads?|advertisement|ad-placeholder|adsbygoogle|nitropay[^\s]*)(?:\s|$)/i;
const CHROME_LINE = /^(?:advertisement|report|remove|×|✕|«|»)$/i;

function parseDimension(raw: string | undefined): number | undefined {
  if (!raw) return undefined;
  const parsed = Number.parseInt(raw.replace(/[^0-9].*$/, ""), 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

function htmlToBlocks(
  html: string,
  options: { baseUrl: string; referer: string },
): NovelBlock[] {
  let source = html
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<script\b[\s\S]*?<\/script>/gi, "")
    .replace(/<style\b[\s\S]*?<\/style>/gi, "")
    .replace(/<noscript\b[\s\S]*?<\/noscript>/gi, "")
    .replace(/<svg\b[\s\S]*?<\/svg>/gi, "")
    .replace(/<iframe\b[\s\S]*?<\/iframe>/gi, "");
  source = removeElementsByClass(source, "div", (cls) => AD_CLASS.test(cls));
  source = removeElementsByClass(source, "aside", (cls) => AD_CLASS.test(cls));

  const images: Array<{ url: string; width?: number; height?: number; caption?: string }> = [];
  source = source.replace(/<img\b[^>]*>/gi, (tag) => {
    const raw = extractAttr(tag, "data-src") ?? extractAttr(tag, "src");
    const url = resolveUrl(raw, options.baseUrl);
    if (!url || /^data:/i.test(url)) return "";
    const width = parseDimension(extractAttr(tag, "width"));
    const height = parseDimension(extractAttr(tag, "height"));
    if (width === 1 && height === 1) return "";
    const caption = cleanText(extractAttr(tag, "alt") ?? "");
    images.push({
      url,
      ...(width !== undefined ? { width } : {}),
      ...(height !== undefined ? { height } : {}),
      ...(caption ? { caption } : {}),
    });
    return `\n\u0000IMG${images.length - 1}\u0000\n`;
  });

  source = source
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(
      /<\/?(?:p|div|h[1-6]|li|ul|ol|blockquote|section|article|header|footer|tr|table|figure|figcaption)\b[^>]*>/gi,
      "\n",
    );
  source = source.replace(/<[^>]*>/g, "");
  source = decodeHtmlEntities(source).replace(/\r\n?/g, "\n").replace(/\u00a0/g, " ");

  const blocks: NovelBlock[] = [];
  for (const rawLine of source.split("\n")) {
    const line = rawLine.replace(/[ \t\f\v]+/g, " ").trim();
    if (!line) continue;
    const parts = line.split(/\u0000IMG(\d+)\u0000/);
    for (let index = 0; index < parts.length; index += 1) {
      const part = parts[index] ?? "";
      if (index % 2 === 0) {
        const text = part.trim();
        if (text && !CHROME_LINE.test(text)) blocks.push({ type: "text", text });
        continue;
      }
      const image = images[Number.parseInt(part, 10)];
      if (!image) continue;
      blocks.push({
        type: "image",
        url: image.url,
        referer: options.referer,
        ...(image.width !== undefined ? { width: image.width } : {}),
        ...(image.height !== undefined ? { height: image.height } : {}),
        ...(image.caption ? { caption: image.caption } : {}),
      });
    }
  }
  return blocks;
}

function htmlToText(html: string): string {
  return htmlToBlocks(html, { baseUrl: SITE_BASE, referer: `${SITE_BASE}/` })
    .flatMap((block) => (block.type === "text" ? [block.text] : []))
    .join("\n\n");
}

function parseStatus(raw: string): MediaItem["status"] {
  const upper = raw.trim().toUpperCase();
  if (upper.includes("COMPLETED")) return "completed";
  if (upper.includes("ONGOING")) return "ongoing";
  return "unknown";
}

function parseTimestamp(raw: string | undefined): number | undefined {
  if (!raw) return undefined;
  const value = Date.parse(raw);
  return Number.isFinite(value) ? value : undefined;
}

function parseTagsFromScope(scope: string): NamedRef[] {
  const tags: NamedRef[] = [];
  const seen = new Set<string>();
  for (const match of scope.matchAll(
    /<a\b[^>]*class="[^"]*\bfiction-tag\b[^"]*"[^>]*>([\s\S]*?)<\/a>/gi,
  )) {
    const href = extractAttr(openingTag(match[0]), "href");
    const id = queryParam(href, "tagsAdd");
    const name = cleanText(match[1]);
    if (!name) continue;
    const key = id ?? name;
    if (seen.has(key)) continue;
    seen.add(key);
    tags.push(id ? { id, name } : { name });
  }
  return tags;
}

function parseFictionId(href: string | undefined): string | undefined {
  return href?.match(/\/fiction\/(\d+)/i)?.[1];
}

/** Parse the cards shared by the ranked lists, search results and tag pages. */
export function parseRoyalroadListHtml(html: string, now = Date.now()): MediaItem[] {
  const items: MediaItem[] = [];
  const seen = new Set<string>();

  const cards = allElementBlocks(html, "div", (cls) =>
    /(?:^|\s)fiction-list-item(?:\s|$)/.test(cls),
  );
  for (const card of cards) {
    const titleAnchor = card.match(
      /<h2\b[^>]*class="[^"]*\bfiction-title\b[^"]*"[^>]*>\s*<a\b[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i,
    );
    if (!titleAnchor) continue;
    const externalId = parseFictionId(titleAnchor[1]);
    if (!externalId || seen.has(externalId)) continue;
    const title = cleanText(titleAnchor[2]);
    if (!title) continue;
    seen.add(externalId);

    const coverTag =
      card.match(/<img\b[^>]*data-type="cover"[^>]*>/i)?.[0] ??
      card.match(/<img\b[^>]*>/i)?.[0] ??
      "";
    const coverRaw =
      extractAttr(coverTag, "data-src") ?? extractAttr(coverTag, "src");
    const statusMatch = card.match(
      /<span\b[^>]*class="[^"]*\blabel\b[^"]*"[^>]*>\s*(ONGOING|COMPLETED|HIATUS|STUB|DROPPED|INACTIVE)\s*<\/span>/i,
    );
    const timeMatch = card.match(/<time\b[^>]*unixtime="(\d+)"/i);
    const timeSeconds = timeMatch ? Number.parseInt(timeMatch[1], 10) : Number.NaN;
    const summaryBlock = findElementBlock(card, "div", (_cls, tagText) =>
      /\bid="description-\d+"/.test(tagText),
    );
    const summary = summaryBlock ? htmlToText(summaryBlock.inner) : "";

    items.push({
      id: `royalroad:${externalId}`,
      sourceId: "royalroad",
      externalId,
      kind: "novel",
      title,
      coverUrl: resolveUrl(coverRaw),
      coverReferer: `${SITE_BASE}/`,
      authors: [],
      tags: parseTagsFromScope(card),
      summary: summary || undefined,
      status: parseStatus(statusMatch?.[1] ?? ""),
      updatedAt: Number.isFinite(timeSeconds) ? timeSeconds * 1000 : now,
    });
  }
  return items;
}

/** The next page number from the pagination "Next" link, if the page has one. */
export function parseRoyalroadNextPage(html: string): string | undefined {
  for (const pager of allElementBlocks(html, "ul", (cls) => /\bpagination\b/.test(cls))) {
    for (const match of pager.matchAll(/<a\b[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi)) {
      if (!/^next\b/i.test(cleanText(match[2]))) continue;
      const page = queryParam(match[1], "page");
      if (page && /^\d+$/.test(page)) return page;
    }
  }
  return undefined;
}

interface RoyalroadChapterEntry {
  id?: number | string;
  title?: string;
  date?: string;
  isUnlocked?: boolean;
}

function extractWindowChapters(html: string): RoyalroadChapterEntry[] | undefined {
  const marker = /window\.chapters\s*=\s*/.exec(html);
  if (!marker) return undefined;
  const start = marker.index + marker[0].length;
  if (html[start] !== "[") return undefined;
  let depth = 0;
  let inString = false;
  let quote = '"';
  let escaped = false;
  for (let index = start; index < html.length; index += 1) {
    const char = html[index];
    if (inString) {
      if (escaped) escaped = false;
      else if (char === "\\") escaped = true;
      else if (char === quote) inString = false;
      continue;
    }
    if (char === '"' || char === "'") {
      inString = true;
      quote = char;
      continue;
    }
    if (char === "[") depth += 1;
    else if (char === "]") {
      depth -= 1;
      if (depth === 0) {
        try {
          const parsed: unknown = JSON.parse(html.slice(start, index + 1));
          return Array.isArray(parsed) ? (parsed as RoyalroadChapterEntry[]) : undefined;
        } catch {
          return undefined;
        }
      }
    }
  }
  return undefined;
}

function buildChapters(
  entries: RoyalroadChapterEntry[],
  fictionId: string,
  mediaId: string,
): { chapters: Chapter[]; access: Record<string, boolean> } {
  const chapters: Chapter[] = [];
  const access: Record<string, boolean> = {};
  const seen = new Set<string>();
  for (const entry of entries) {
    const rawId = entry.id;
    const chapterId =
      typeof rawId === "number"
        ? rawId
        : typeof rawId === "string" && /^\d+$/.test(rawId)
          ? Number.parseInt(rawId, 10)
          : Number.NaN;
    if (!Number.isFinite(chapterId)) continue;
    const externalId = `${fictionId}/${chapterId}`;
    if (seen.has(externalId)) continue;
    const title = cleanText(String(entry.title ?? "")) || `Chapter ${chapterId}`;
    const publishedAt = parseTimestamp(entry.date);
    seen.add(externalId);
    chapters.push({
      id: `${mediaId}:${externalId}`,
      mediaId,
      externalId,
      index: chapters.length,
      title,
      ...(publishedAt !== undefined ? { publishedAt } : {}),
    });
    access[externalId] = entry.isUnlocked !== false;
  }
  return { chapters, access };
}

function parseChapterTable(html: string, fictionId: string, mediaId: string): Chapter[] {
  const table = findElementBlock(html, "table", (_cls, tagText) => /\bid="chapters"/.test(tagText));
  if (!table) return [];
  const chapters: Chapter[] = [];
  const seen = new Set<string>();
  for (const row of table.inner.matchAll(
    /<tr\b[^>]*class="[^"]*\bchapter-row\b[^"]*"[^>]*>([\s\S]*?)<\/tr>/gi,
  )) {
    const rowHtml = row[1] ?? "";
    const rowTag = openingTag(row[0]);
    const url =
      extractAttr(rowTag, "data-url") ??
      extractAttr(rowHtml.match(/<a\b[^>]*>[\s\S]*?<\/a>/i)?.[0] ?? "", "href");
    const pathMatch = url?.match(/\/fiction\/(\d+)\/[^/]+\/chapter\/(\d+)/i);
    if (!pathMatch) continue;
    const externalId = `${pathMatch[1] ?? fictionId}/${pathMatch[2]}`;
    if (seen.has(externalId)) continue;
    const title = cleanText(
      rowHtml.match(/<a\b[^>]*>([\s\S]*?)<\/a>/i)?.[1] ?? "",
    );
    if (!title) continue;
    seen.add(externalId);
    const timeMatch = rowHtml.match(/<time\b[^>]*unixtime="(\d+)"/i);
    const seconds = timeMatch ? Number.parseInt(timeMatch[1], 10) : Number.NaN;
    chapters.push({
      id: `${mediaId}:${externalId}`,
      mediaId,
      externalId,
      index: chapters.length,
      title,
      ...(Number.isFinite(seconds) ? { publishedAt: seconds * 1000 } : {}),
    });
  }
  return chapters;
}

export interface ParsedRoyalroadDetail {
  item: MediaItem;
  chapters: Chapter[];
  /** Whether each chapter is readable without a subscription. Empty when the page lacks its chapter JSON. */
  chapterAccess: Record<string, boolean>;
}

export function parseRoyalroadDetailHtml(
  html: string,
  externalId: string,
  now = Date.now(),
): ParsedRoyalroadDetail {
  const fictionId = externalId.match(/^(\d+)/)?.[1] ?? externalId;
  const mediaId = `royalroad:${fictionId}`;
  const title = cleanText(html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i)?.[1] ?? "");

  const coverTag = html.match(/<img\b[^>]*data-type="cover"[^>]*>/i)?.[0] ?? "";
  const coverRaw =
    extractAttr(coverTag, "data-src") ?? extractAttr(coverTag, "src");

  const titleBlock = findElementBlock(html, "div", (cls) => /\bfic-title\b/.test(cls))?.inner;
  const authorScope =
    titleBlock ??
    (() => {
      const titleIndex = html.search(/<h1\b/i);
      return titleIndex >= 0 ? html.slice(titleIndex, titleIndex + 4000) : html;
    })();
  const authors: NamedRef[] = [];
  for (const match of authorScope.matchAll(
    /<a\b[^>]*href="\/profile\/(\d+)"[^>]*>([\s\S]*?)<\/a>/gi,
  )) {
    const id = match[1] ?? "";
    const name = cleanText(match[2] ?? "");
    if (!id || !name || authors.some((author) => author.id === id)) continue;
    authors.push({ id, name });
  }

  const descriptionBlock = findElementBlock(html, "div", (cls) => /\bdescription\b/.test(cls));
  const hiddenDescription = descriptionBlock
    ? findElementBlock(descriptionBlock.inner, "div", (cls) => /\bhidden-content\b/.test(cls))
    : undefined;
  const summaryHtml = hiddenDescription?.inner ?? descriptionBlock?.inner ?? "";
  const summary = summaryHtml ? htmlToText(summaryHtml) : "";

  const infoStart = html.search(/<div\b[^>]*class="[^"]*\bfiction-info\b/);
  const descriptionIndex = html.indexOf('class="description"', Math.max(0, infoStart));
  const tagScope =
    infoStart >= 0
      ? html.slice(
          infoStart,
          descriptionIndex > infoStart ? descriptionIndex : Math.min(html.length, infoStart + 40_000),
        )
      : html.slice(0, 40_000);
  const tags = parseTagsFromScope(tagScope);
  const statusMatch = tagScope.match(
    /<span\b[^>]*class="[^"]*\blabel\b[^"]*"[^>]*>\s*(ONGOING|COMPLETED|HIATUS|STUB|DROPPED|INACTIVE)\s*<\/span>/i,
  );

  const windowChapters = extractWindowChapters(html);
  let chapters: Chapter[] = [];
  let chapterAccess: Record<string, boolean> = {};
  if (windowChapters && windowChapters.length > 0) {
    const built = buildChapters(windowChapters, fictionId, mediaId);
    chapters = built.chapters;
    chapterAccess = built.access;
  }
  if (chapters.length === 0) {
    // Older captures and any page without the JSON still carry the chapter table.
    chapters = parseChapterTable(html, fictionId, mediaId);
  }

  const chapterDates = chapters
    .map((chapter) => chapter.publishedAt)
    .filter((date): date is number => date !== undefined);
  const updatedAt = chapterDates.length > 0 ? Math.max(...chapterDates) : now;

  return {
    item: {
      id: mediaId,
      sourceId: "royalroad",
      externalId: fictionId,
      kind: "novel",
      title,
      coverUrl: resolveUrl(coverRaw),
      coverReferer: `${SITE_BASE}/`,
      authors,
      tags,
      summary: summary || undefined,
      status: parseStatus(statusMatch?.[1] ?? ""),
      updatedAt,
    },
    chapters,
    chapterAccess,
  };
}

/** Parse the chapter text root; page chrome, ads and the author-note portlet stay out. */
export function parseRoyalroadContentHtml(
  html: string,
  referer = `${SITE_BASE}/`,
): NovelBlock[] {
  const content = findElementBlock(html, "div", (cls) => /\bchapter-content\b/.test(cls));
  if (!content) return [];
  return htmlToBlocks(content.inner, { baseUrl: SITE_BASE, referer });
}

function parseAuthorName(html: string): string {
  const title = decodeHtmlEntities(html.match(/<title>([\s\S]*?)<\/title>/i)?.[1] ?? "");
  const withoutSite = title.replace(/\s*[|–-]\s*Royal Road\s*$/i, "").trim();
  return withoutSite.replace(/['’]s Fictions$/i, "").trim();
}

/** Parse the author-specific card layout on `/profile/<id>/fictions`. */
export function parseRoyalroadAuthorFictionsHtml(
  html: string,
  authorId: string,
  now = Date.now(),
): MediaItem[] {
  const authorName = parseAuthorName(html) || authorId;
  const items: MediaItem[] = [];
  const seen = new Set<string>();

  for (const card of allElementBlocks(html, "div", (cls) =>
    /(?:^|\s)mt-element-overlay(?:\s|$)/.test(cls),
  )) {
    const coverId = extractAttr(card.match(/<img\b[^>]*>/i)?.[0] ?? "", "id");
    const externalId =
      coverId?.match(/^cover-(\d+)-/)?.[1] ??
      card.match(
        /<a\b[^>]*href="\/fiction\/(\d+)\/[^"]*"[^>]*>\s*View Page\s*<\/a>/i,
      )?.[1];
    if (!externalId || seen.has(externalId)) continue;

    const heading = card.match(/<h2\b[^>]*>([\s\S]*?)<\/h2>/i)?.[1] ?? "";
    const title = cleanText(heading.split(/<br\s*\/?>/i, 1)[0] ?? "");
    if (!title) continue;
    seen.add(externalId);

    const coverTag = card.match(/<img\b[^>]*>/i)?.[0] ?? "";
    const coverRaw =
      extractAttr(coverTag, "data-src") ?? extractAttr(coverTag, "src");
    const statusMatch = heading.match(
      /<small\b[^>]*class="[^"]*font-white[^"]*"[^>]*>\s*(ONGOING|COMPLETED|HIATUS|STUB|DROPPED|INACTIVE)\s*<\/small>/i,
    );
    const description = findElementBlock(card, "div", (cls) =>
      /\bfiction-description\b/.test(cls),
    )?.inner;
    const summary = description ? htmlToText(description) : "";

    items.push({
      id: `royalroad:${externalId}`,
      sourceId: "royalroad",
      externalId,
      kind: "novel",
      title,
      coverUrl: resolveUrl(coverRaw),
      coverReferer: `${SITE_BASE}/`,
      authors: [{ id: authorId, name: authorName }],
      tags: [],
      summary: summary || undefined,
      status: parseStatus(statusMatch?.[1] ?? ""),
      updatedAt: now,
    });
  }
  return items;
}

function emptyContentError(): Error {
  const error = new Error(NOVEL_CONTENT_EMPTY) as Error & { code: string };
  error.code = NOVEL_CONTENT_EMPTY;
  return error;
}

function cursorPage(cursor?: string): number {
  if (!cursor) return 1;
  const parsed = Number.parseInt(cursor, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 1;
}

interface AccessEntry {
  fetchedAt: number;
  access: Map<string, boolean>;
}

export function createRoyalroadSource(
  transport: HttpTransport = nativeHttpTransport,
): SourceAdapter {
  const accessCache = new Map<string, AccessEntry>();

  async function fetchHtml(url: string, referer = `${SITE_BASE}/`): Promise<string> {
    const response = await transport.fetch({
      url,
      method: "GET",
      headers: { ...ROYALROAD_HEADERS, Referer: referer },
      timeoutMs: 20_000,
    });
    if (response.status < 200 || response.status >= 300) {
      throw httpStatusError(response.status, url);
    }
    return response.bodyText;
  }

  function rememberAccess(fictionId: string, access: Record<string, boolean>): void {
    accessCache.set(fictionId, {
      fetchedAt: Date.now(),
      access: new Map(Object.entries(access)),
    });
  }

  function listPage(html: string): PageResult<MediaItem> {
    const nextCursor = parseRoyalroadNextPage(html);
    return {
      items: parseRoyalroadListHtml(html),
      hasNext: nextCursor !== undefined,
      ...(nextCursor !== undefined ? { nextCursor } : {}),
    };
  }

  /**
   * Royal Road server-renders early-access chapters for subscribers but exposes
   * the current access state in `window.chapters.isUnlocked`. Check that before
   * fetching a chapter so a paid chapter is never read without entitlement.
   */
  async function chapterAccess(fictionId: string): Promise<Map<string, boolean>> {
    const cached = accessCache.get(fictionId);
    if (cached && Date.now() - cached.fetchedAt < ACCESS_CACHE_TTL) return cached.access;
    try {
      const html = await fetchHtml(`${SITE_BASE}/fiction/${fictionId}`, `${SITE_BASE}/`);
      const parsed = parseRoyalroadDetailHtml(html, fictionId);
      rememberAccess(fictionId, parsed.chapterAccess);
      return new Map(Object.entries(parsed.chapterAccess));
    } catch (error) {
      if (cached) return cached.access;
      throw error;
    }
  }

  return {
    id: "royalroad",
    name: "Royal Road",
    kinds: ["novel"] as readonly MediaKind[],
    defaultReferer: `${SITE_BASE}/`,
    browseTabs: ["popular", "latest", "weekly", "updated", "rookie", "recommended"],
    searchOrders: ["relevance", "popular", "latest", "updated", "views", "favorites", "length"],

    async discover(_kind, tab, cursor) {
      const path = BROWSE_PATHS[tab] ?? "trending";
      const page = cursorPage(cursor);
      const url = `${SITE_BASE}/fictions/${path}${page > 1 ? `?page=${page}` : ""}`;
      return listPage(await fetchHtml(url));
    },

    async search(_kind, query, cursor, order) {
      const keyword = query.trim();
      if (!keyword) return { items: [], hasNext: false };
      const field = SEARCH_ORDER_FIELDS[order ?? "relevance"] ?? SEARCH_ORDER_FIELDS.relevance;
      const page = cursorPage(cursor);
      const params = [
        `title=${encodeURIComponent(keyword)}`,
        `orderBy=${field.by}`,
        `dir=${field.dir}`,
      ];
      if (page > 1) params.push(`page=${page}`);
      return listPage(await fetchHtml(`${SITE_BASE}/fictions/search?${params.join("&")}`));
    },

    async getDetail(externalId): Promise<MediaDetailResult> {
      const fictionId = externalId.trim().match(/^(\d+)(?:\/.*)?$/)?.[1];
      if (!fictionId) throw new Error(`Invalid royalroad novel id: ${externalId}`);
      const url = `${SITE_BASE}/fiction/${fictionId}`;
      const html = await fetchHtml(url, `${SITE_BASE}/`);
      const parsed = parseRoyalroadDetailHtml(html, fictionId);
      rememberAccess(fictionId, parsed.chapterAccess);
      return { item: parsed.item, chapters: parsed.chapters };
    },

    async getNovelContent(chapterExternalId) {
      const match = chapterExternalId.trim().match(/^(\d+)\/(\d+)$/);
      if (!match) throw new Error(`Invalid royalroad chapter id: ${chapterExternalId}`);
      const fictionId = match[1] ?? "";
      const chapterId = match[2] ?? "";
      const access = await chapterAccess(fictionId);
      if (access.get(`${fictionId}/${chapterId}`) !== true) {
        throw emptyContentError();
      }
      const chapterUrl = `${SITE_BASE}/fiction/${fictionId}/chapter/${chapterId}`;
      const html = await fetchHtml(chapterUrl, `${SITE_BASE}/fiction/${fictionId}`);
      const blocks = parseRoyalroadContentHtml(html, chapterUrl);
      if (blocks.length === 0) throw emptyContentError();
      return blocks;
    },

    async getAuthorWorks(authorId, cursor) {
      const id = authorId.trim();
      if (!/^\d+$/.test(id)) throw new Error(`Invalid royalroad author id: ${authorId}`);
      const page = cursorPage(cursor);
      const url = `${SITE_BASE}/profile/${id}/fictions${page > 1 ? `?page=${page}` : ""}`;
      const html = await fetchHtml(url, `${SITE_BASE}/profile/${id}`);
      const items = parseRoyalroadAuthorFictionsHtml(html, id);
      const nextCursor = parseRoyalroadNextPage(html);
      return {
        items,
        hasNext: nextCursor !== undefined,
        ...(nextCursor !== undefined ? { nextCursor } : {}),
      };
    },

    async getTagWorks(tag, cursor) {
      const slug = tag.trim();
      if (!slug) return { items: [], hasNext: false };
      const page = cursorPage(cursor);
      const params = [`tagsAdd=${encodeURIComponent(slug)}`];
      if (page > 1) params.push(`page=${page}`);
      return listPage(await fetchHtml(`${SITE_BASE}/fictions/search?${params.join("&")}`));
    },
  };
}
