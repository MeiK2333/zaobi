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

const SITE_BASE = "https://www.wuxiaworld.com";
/**
 * The main site is a client-rendered SPA whose HTML carries no chapter text.
 * Wuxiaworld publishes the same public catalogue, chapter list and chapter text
 * on its server-rendered "Lite" host (linked from the footer of every page), so
 * the adapter reads those pages. Canonical URLs and cover referers stay on www.
 */
const READ_BASE = "https://lite.wuxiaworld.com";
const MAX_CATALOG_PAGES = 200;

const WUXIAWORLD_HEADERS: Record<string, string> = {
  "User-Agent": DEFAULT_USER_AGENT,
  Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
  "Accept-Language": "en-US,en;q=0.9",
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

function resolveUrl(raw: string | undefined, base = READ_BASE): string {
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

/** Find the balanced closing tag for an element that starts at `startIndex`. */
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
  test: (cls: string) => boolean,
): string[] {
  const re = new RegExp(`<${tag}\\b[^>]*>`, "gi");
  const blocks: string[] = [];
  for (const match of html.matchAll(re)) {
    const cls = extractAttr(match[0], "class") ?? "";
    if (!test(cls)) continue;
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

/**
 * Convert the chapter HTML that sits inside a content element into reader
 * blocks. Scripts, styles, ads, comments and page chrome are dropped; text and
 * inline images keep their reading order.
 */
function htmlToBlocks(
  html: string,
  options: { baseUrl: string; referer: string; base?: string },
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

  const images: Array<{
    url: string;
    width?: number;
    height?: number;
    caption?: string;
  }> = [];
  source = source.replace(/<img\b[^>]*>/gi, (tag) => {
    const raw = extractAttr(tag, "data-src") ?? extractAttr(tag, "src");
    const url = resolveUrl(raw, options.base ?? options.baseUrl);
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
  return htmlToBlocks(html, { baseUrl: READ_BASE, referer: `${SITE_BASE}/` })
    .flatMap((block) => (block.type === "text" ? [block.text] : []))
    .join("\n\n");
}

function parseStatus(raw: string): MediaItem["status"] {
  const lower = raw.toLowerCase();
  if (lower.includes("completed")) return "completed";
  if (lower.includes("ongoing")) return "ongoing";
  return "unknown";
}

function parseWuxiaworldBookSlug(href: string | undefined): string | undefined {
  if (!href) return undefined;
  const match = href.match(/\/novel\/([^/?#]+)/i);
  return match?.[1];
}

function parseWuxiaworldChapterPath(
  href: string | undefined,
): { book: string; chapter: string } | undefined {
  if (!href) return undefined;
  const path = href.startsWith("//") ? `https:${href}` : href;
  const match = path.match(/\/novel\/([^/?#]+)\/([^/?#]+)/i);
  if (!match) return undefined;
  return { book: match[1], chapter: match[2] };
}

function parseWuxiaworldSearchOrder(order: SearchOrder | undefined): string {
  if (order === "latest") return "new";
  if (order === "length") return "chapters";
  return "popular";
}

/** Parse the book cards shared by browse and search pages. */
export function parseWuxiaworldListHtml(html: string, now = Date.now()): MediaItem[] {
  const items: MediaItem[] = [];
  const seen = new Set<string>();

  for (const card of allElementBlocks(html, "td", (cls) => /\bnovel-cell\b/.test(cls))) {
    const titleBlock =
      card.match(/<p\b[^>]*class="[^"]*\btitle\b[^"]*"[^>]*>([\s\S]*?)<\/p>/i)?.[1] ?? "";
    const titleAnchor = titleBlock.match(/<a\b[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i);
    if (!titleAnchor) continue;
    const externalId = parseWuxiaworldBookSlug(titleAnchor[1]);
    if (!externalId || seen.has(externalId)) continue;
    const title = cleanText(titleAnchor[2]);
    if (!title) continue;
    seen.add(externalId);

    const coverTag = card.match(/<img\b[^>]*>/i)?.[0] ?? "";
    const coverRaw =
      extractAttr(coverTag, "data-src") ?? extractAttr(coverTag, "src");
    const tagText = cleanText(
      card.match(/<p\b[^>]*class="[^"]*\btag\b[^"]*"[^>]*>([\s\S]*?)<\/p>/i)?.[1] ?? "",
    );
    const [statusRaw = ""] = tagText.split("·");
    const synopsis = cleanText(
      card.match(/<p\b[^>]*class="[^"]*\bsyn\b[^"]*"[^>]*>([\s\S]*?)<\/p>/i)?.[1] ?? "",
    );

    items.push({
      id: `wuxiaworld:${externalId}`,
      sourceId: "wuxiaworld",
      externalId,
      kind: "novel",
      title,
      coverUrl: resolveUrl(coverRaw),
      coverReferer: `${SITE_BASE}/`,
      authors: [],
      // Genres on Wuxiaworld are plain text without a navigable tag page.
      tags: [],
      summary: synopsis || undefined,
      status: parseStatus(statusRaw),
      updatedAt: now,
    });
  }
  return items;
}

/** Parse one chapter-list page. Returns entries in site order without duplicates. */
export function parseWuxiaworldChaptersHtml(
  html: string,
  mediaId: string,
  bookSlug: string,
): Chapter[] {
  const tocBlock =
    findElementBlock(html, "ul", (cls) => /\btoc\b/.test(cls))?.inner ?? html;
  const chapters: Chapter[] = [];
  const seen = new Set<string>();

  for (const match of tocBlock.matchAll(/<a\b[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi)) {
    const chapterPath = parseWuxiaworldChapterPath(match[1]);
    if (!chapterPath || chapterPath.book !== bookSlug) continue;
    const externalId = `${chapterPath.book}/${chapterPath.chapter}`;
    if (seen.has(externalId)) continue;
    const title = cleanText(match[2]);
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

/** Total TOC pages, from the "Page 1 of N" label. */
export function parseWuxiaworldCatalogPageCount(html: string): number {
  const match = html.match(/Page\s+\d+\s+of\s+(\d+)/i);
  if (!match) return 1;
  const total = Number.parseInt(match[1], 10);
  return Number.isFinite(total) && total > 0 ? total : 1;
}

/** The opaque `after` offset of the pager's Next link, if any. */
export function parseWuxiaworldNextCursor(html: string): string | undefined {
  const pager = findElementBlock(html, "div", (cls) => /\bpager\b/.test(cls));
  if (!pager) return undefined;
  for (const match of pager.inner.matchAll(/<a\b[^>]*>[\s\S]*?<\/a>/gi)) {
    const tag = openingTag(match[0]);
    const cls = extractAttr(tag, "class") ?? "";
    if (!/\bnext\b/i.test(cls)) continue;
    return queryParam(extractAttr(tag, "href"), "after");
  }
  return undefined;
}

export interface ParsedWuxiaworldDetail {
  item: MediaItem;
  chapters: Chapter[];
  pageCount: number;
}

/** Parse the server-rendered novel page: metadata, synopsis, and the first TOC page. */
export function parseWuxiaworldDetailHtml(
  html: string,
  externalId: string,
  now = Date.now(),
): ParsedWuxiaworldDetail {
  const mediaId = `wuxiaworld:${externalId}`;
  const title = cleanText(html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i)?.[1] ?? "");
  const coverTag =
    html.match(/<div\b[^>]*class="[^"]*\bcover\b[^"]*"[^>]*>[\s\S]*?<img\b[^>]*>/i)?.[0] ??
    html.match(/<img\b[^>]*>/i)?.[0] ??
    "";
  const imageTag = coverTag.match(/<img\b[^>]*>/i)?.[0] ?? "";
  const coverRaw =
    extractAttr(imageTag, "data-src") ?? extractAttr(imageTag, "src");

  const metaHtml =
    findElementBlock(html, "p", (cls) => /\bmuted\b/.test(cls) && /\bsmall\b/.test(cls))?.inner ??
    "";
  const meta = cleanText(metaHtml);
  const segments = meta
    .split("·")
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
  const statusRaw = segments[0] ?? "";
  const authorSegment = segments.find((part) => /^Author\s*:/i.test(part));
  const authorName = authorSegment
    ? authorSegment.replace(/^Author\s*:\s*/i, "").trim()
    : "";

  const synopsisBlock =
    findElementBlock(html, "div", (cls) => /\bchapter-body\b/.test(cls))?.inner ?? "";
  const summary = synopsisBlock ? htmlToText(synopsisBlock) : "";

  const authors: NamedRef[] = authorName ? [{ name: authorName }] : [];
  const chapters = parseWuxiaworldChaptersHtml(html, mediaId, externalId);
  return {
    item: {
      id: mediaId,
      sourceId: "wuxiaworld",
      externalId,
      kind: "novel",
      title,
      coverUrl: resolveUrl(coverRaw),
      coverReferer: `${SITE_BASE}/`,
      authors,
      tags: [],
      summary: summary || undefined,
      status: parseStatus(statusRaw),
      updatedAt: now,
    },
    chapters,
    pageCount: parseWuxiaworldCatalogPageCount(html),
  };
}

/** Parse one chapter page into reader blocks. Premium notice pages have no body. */
export function parseWuxiaworldContentHtml(html: string): NovelBlock[] {
  const body =
    findElementBlock(html, "div", (_cls, tagText) => /\bid="chapter-body"/.test(tagText))?.inner ??
    findElementBlock(html, "div", (cls) => /\bchapter-body\b/.test(cls))?.inner;
  if (!body) return [];
  return htmlToBlocks(body, { baseUrl: READ_BASE, referer: `${SITE_BASE}/` });
}

function emptyContentError(): Error {
  const error = new Error(NOVEL_CONTENT_EMPTY) as Error & { code: string };
  error.code = NOVEL_CONTENT_EMPTY;
  return error;
}

function mergeChapters(chunks: Chapter[][]): Chapter[] {
  const merged: Chapter[] = [];
  const seen = new Set<string>();
  for (const chunk of chunks) {
    for (const chapter of chunk) {
      if (seen.has(chapter.externalId)) continue;
      seen.add(chapter.externalId);
      merged.push({ ...chapter, index: merged.length });
    }
  }
  return merged;
}

function validSlugPart(raw: string): boolean {
  return /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(raw);
}

export function createWuxiaworldSource(
  transport: HttpTransport = nativeHttpTransport,
): SourceAdapter {
  async function fetchHtml(url: string, referer = `${READ_BASE}/`): Promise<string> {
    const response = await transport.fetch({
      url,
      method: "GET",
      headers: { ...WUXIAWORLD_HEADERS, Referer: referer },
      timeoutMs: 20_000,
    });
    if (response.status < 200 || response.status >= 300) {
      throw httpStatusError(response.status, url);
    }
    return response.bodyText;
  }

  function listPage(html: string): PageResult<MediaItem> {
    const nextCursor = parseWuxiaworldNextCursor(html);
    return {
      items: parseWuxiaworldListHtml(html),
      hasNext: nextCursor !== undefined,
      ...(nextCursor !== undefined ? { nextCursor } : {}),
    };
  }

  function novelUrl(slug: string): string {
    return `${READ_BASE}/novel/${encodeURIComponent(slug)}`;
  }

  function chapterUrl(book: string, chapter: string): string {
    return `${READ_BASE}/novel/${encodeURIComponent(book)}/${encodeURIComponent(chapter)}`;
  }

  return {
    id: "wuxiaworld",
    name: "Wuxiaworld",
    kinds: ["novel"] as readonly MediaKind[],
    defaultReferer: `${SITE_BASE}/`,
    browseTabs: ["popular", "latest"],
    searchOrders: ["popular", "latest", "length"],

    async discover(_kind, tab, cursor) {
      const sort = tab === "latest" ? "new" : "popular";
      const params = [`sort=${sort}`];
      if (cursor) params.push(`after=${encodeURIComponent(cursor)}`);
      return listPage(await fetchHtml(`${READ_BASE}/novels?${params.join("&")}`));
    },

    async search(_kind, query, cursor, order) {
      const keyword = query.trim();
      if (!keyword) return { items: [], hasNext: false };
      const params = [
        `q=${encodeURIComponent(keyword)}`,
        `sort=${parseWuxiaworldSearchOrder(order)}`,
      ];
      if (cursor) params.push(`after=${encodeURIComponent(cursor)}`);
      return listPage(await fetchHtml(`${READ_BASE}/novels?${params.join("&")}`));
    },

    async getDetail(externalId): Promise<MediaDetailResult> {
      const slug = externalId.trim();
      if (!validSlugPart(slug)) {
        throw new Error(`Invalid wuxiaworld novel id: ${externalId}`);
      }
      const detailUrl = novelUrl(slug);
      const detailHtml = await fetchHtml(detailUrl, `${READ_BASE}/`);
      const parsed = parseWuxiaworldDetailHtml(detailHtml, slug);
      if (parsed.pageCount <= 1 || parsed.pageCount > MAX_CATALOG_PAGES) {
        return { item: parsed.item, chapters: parsed.chapters };
      }

      const pageNumbers = Array.from(
        { length: parsed.pageCount - 1 },
        (_, index) => index + 2,
      );
      try {
        // Keep the TOC fan-out modest on very long novels (7k+ chapters).
        const pages: string[] = [];
        for (let start = 0; start < pageNumbers.length; start += 6) {
          const batch = pageNumbers.slice(start, start + 6);
          pages.push(
            ...(await Promise.all(
              batch.map((page) => fetchHtml(`${detailUrl}?toc=${page}`, detailUrl)),
            )),
          );
        }
        return {
          item: parsed.item,
          chapters: mergeChapters([
            parsed.chapters,
            ...pages.map((pageHtml) =>
              parseWuxiaworldChaptersHtml(pageHtml, parsed.item.id, slug),
            ),
          ]),
        };
      } catch {
        // A failed later TOC page keeps the first catalog page usable.
        return { item: parsed.item, chapters: parsed.chapters };
      }
    },

    async getNovelContent(chapterExternalId) {
      const trimmed = chapterExternalId.trim().replace(/^\/+|\/+$/g, "");
      const parts = trimmed.split("/");
      if (parts.length !== 2 || !validSlugPart(parts[0] ?? "") || !validSlugPart(parts[1] ?? "")) {
        throw new Error(`Invalid wuxiaworld chapter id: ${chapterExternalId}`);
      }
      const book = parts[0] ?? "";
      const chapter = parts[1] ?? "";
      // Wuxiaworld Lite returns the whole chapter in one response; premium
      // chapters render a sign-in notice instead of a chapter body.
      const html = await fetchHtml(chapterUrl(book, chapter), `${novelUrl(book)}`);
      const blocks = parseWuxiaworldContentHtml(html);
      if (blocks.length === 0) throw emptyContentError();
      return blocks;
    },
  };
}
