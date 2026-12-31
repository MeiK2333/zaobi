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

const SITE_BASE = "https://www.d8zw.com";
const PAGE_SIZE = 20;
const MAX_CATALOG_PAGES = 100;
const MAX_CHAPTER_PAGES = 50;

const D8ZW_HEADERS: Record<string, string> = {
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

function resolveD8zwUrl(raw?: string): string {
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

function bookPathFromHref(href: string): string | undefined {
  const path = pathOfHref(href);
  const match = path?.match(/^\/(\d+)\/(\d+)\/?$/);
  return match ? `${match[1]}/${match[2]}` : undefined;
}

function chapterPathFromHref(href: string): string | undefined {
  const path = pathOfHref(href);
  const match = path?.match(/^\/(\d+)\/(\d+)\/(\d+)\.html$/);
  return match ? `${match[1]}/${match[2]}/${match[3]}` : undefined;
}

function parseStatus(raw: string): MediaItem["status"] {
  if (raw.includes("完本") || raw.includes("完结")) return "completed";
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

  const monthDay = raw.match(/(\d{1,2})-(\d{1,2})\s+(\d{1,2}):(\d{2}):(\d{2})/);
  if (!monthDay) return now;
  const year = new Date(now + 8 * 60 * 60 * 1000).getUTCFullYear();
  const month = monthDay[1].padStart(2, "0");
  const day = monthDay[2].padStart(2, "0");
  const hour = monthDay[3].padStart(2, "0");
  let value = Date.parse(`${year}-${month}-${day}T${hour}:${monthDay[4]}:${monthDay[5]}+08:00`);
  if (!Number.isFinite(value)) return now;
  // Ranking pages omit the year; a date far in the future belongs to last year.
  if (value > now + 24 * 60 * 60 * 1000) {
    value = Date.parse(`${year - 1}-${month}-${day}T${hour}:${monthDay[4]}:${monthDay[5]}+08:00`);
  }
  return Number.isFinite(value) ? value : now;
}

function firstAnchor(fragment: string | undefined): { href: string; inner: string } | undefined {
  if (!fragment) return undefined;
  const match = fragment.match(/<a\b[^>]*>([\s\S]*?)<\/a>/i);
  if (!match) return undefined;
  return { href: extractAttr(openingTag(match[0]), "href") ?? "", inner: match[1] };
}

function paginationBlock(html: string): string | undefined {
  return html.match(
    /<ul\b[^>]*class="[^"]*\bpagination\b[^"]*"[^>]*>([\s\S]*?)<\/ul>/i,
  )?.[1];
}

/** The site shows the current and total page as a `1/16` page-link label. */
export function parseD8zwPageCount(html: string): number | undefined {
  const block = paginationBlock(html);
  if (!block) return undefined;
  const match = block.match(
    /<a\b[^>]*class="[^"]*\bpage-link\b[^"]*"[^>]*>\s*\d+\s*\/\s*(\d+)\s*<\/a>/i,
  );
  if (!match) return undefined;
  const total = Number.parseInt(match[1], 10);
  return Number.isFinite(total) && total > 0 ? total : undefined;
}

function pageHasNext(html: string, page: number, itemCount: number): boolean {
  const total = parseD8zwPageCount(html);
  if (total !== undefined) return page < total;
  const block = paginationBlock(html);
  if (block) {
    return /aria-label="Next"/i.test(block) || /(?:>|&gt;)\s*下一页/.test(block);
  }
  return itemCount >= PAGE_SIZE;
}

function pageNumber(cursor?: string): number {
  if (!cursor) return 1;
  const parsed = Number.parseInt(cursor, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 1;
}

/** Parse the book cards shared by rankings, recent updates, search, and author results. */
export function parseD8zwListHtml(html: string, now = Date.now()): MediaItem[] {
  const items: MediaItem[] = [];
  const seen = new Set<string>();

  for (const match of html.matchAll(/<dl\b[^>]*>([\s\S]*?)<\/dl>/gi)) {
    const card = match[1];
    const heading = card.match(/<h3\b[^>]*>([\s\S]*?)<\/h3>/i)?.[1];
    const anchor = firstAnchor(heading);
    if (!anchor) continue;
    const externalId = bookPathFromHref(anchor.href);
    if (!externalId || seen.has(externalId)) continue;

    const title = cleanText(anchor.inner).replace(/^\[[^\]]+\]\s*/, "");
    if (!title) continue;
    seen.add(externalId);

    const coverTag = card.match(/<img\b[^>]*>/i)?.[0] ?? "";
    const coverRaw =
      extractAttr(coverTag, "data-original") ??
      extractAttr(coverTag, "data-src") ??
      extractAttr(coverTag, "src");
    const authorRaw = cleanText(card.match(/作者[：:]([\s\S]*?)<\/dd>/i)?.[1] ?? "")
      .replace(/^[：:\s]+/, "");
    const statusRaw = cleanText(card.match(/状态[：:]\s*([^<]+)/i)?.[1] ?? "");
    const updatedRaw = cleanText(card.match(/更新时间[：:]\s*([^<]+)/i)?.[1] ?? "");

    const authors: NamedRef[] = authorRaw ? [{ name: authorRaw }] : [];
    items.push({
      id: `d8zw:${externalId}`,
      sourceId: "d8zw",
      externalId,
      kind: "novel",
      title,
      coverUrl: resolveD8zwUrl(coverRaw),
      coverReferer: `${SITE_BASE}/`,
      authors,
      tags: [],
      status: parseStatus(statusRaw),
      updatedAt: parseTimestamp(updatedRaw, now),
    });
  }

  return items;
}

/** Parse the current chapter-list page; the "latest chapters" block is intentionally ignored. */
export function parseD8zwChaptersHtml(
  html: string,
  mediaId: string,
  bookPath?: string,
): Chapter[] {
  const block = html.match(
    /<div\b[^>]*class="[^"]*\bbook_list2\b[^"]*"[^>]*>([\s\S]*?)<\/div>/i,
  )?.[1];
  if (!block) return [];

  const chapters: Chapter[] = [];
  const seen = new Set<string>();
  for (const match of block.matchAll(/<li\b[^>]*>\s*<a\b[^>]*>[\s\S]*?<\/a>\s*<\/li>/gi)) {
    const anchor = firstAnchor(match[0]);
    if (!anchor) continue;
    const externalId = chapterPathFromHref(anchor.href);
    if (!externalId || seen.has(externalId)) continue;
    if (bookPath && !externalId.startsWith(`${bookPath}/`)) continue;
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

export interface ParsedD8zwDetail {
  item: MediaItem;
  chapters: Chapter[];
  pageCount: number;
}

export function parseD8zwDetailHtml(
  html: string,
  externalId: string,
  now = Date.now(),
): ParsedD8zwDetail {
  const mediaId = `d8zw:${externalId}`;
  const title = cleanText(html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i)?.[1] ?? "");
  const header =
    html.match(/<div\b[^>]*class="row book_info"[^>]*>([\s\S]*?)<div\b[^>]*id="intro_pc"/i)?.[1] ??
    html;
  const coverTag = header.match(/<img\b[^>]*>/i)?.[0] ?? "";
  const coverRaw =
    extractAttr(coverTag, "data-original") ??
    extractAttr(coverTag, "data-src") ??
    extractAttr(coverTag, "src");
  const authorRaw = cleanText(
    html.match(/<li\b[^>]*>\s*作者[：:]([\s\S]*?)<\/li>/i)?.[1] ?? "",
  ).replace(/^[：:\s]+/, "");
  const statusRaw = cleanText(html.match(/<li\b[^>]*>\s*状态[：:]\s*([^<]*)<\/li>/i)?.[1] ?? "");
  const updatedRaw = cleanText(
    html.match(/<li\b[^>]*>\s*更新时间[：:]\s*([^<]*)<\/li>/i)?.[1] ?? "",
  );

  const intro = html.match(
    /<div\b[^>]*id="intro_pc"[^>]*>([\s\S]*?)<\/div>/i,
  )?.[1];
  let summary = intro ? cleanText(intro).replace(/^简介[：:]\s*/, "") : "";
  const promoIndex = summary.indexOf("您要是觉得");
  if (promoIndex >= 0) summary = summary.slice(0, promoIndex).trim();

  const chapters = parseD8zwChaptersHtml(html, mediaId, externalId);
  const authors: NamedRef[] = authorRaw ? [{ name: authorRaw }] : [];
  return {
    item: {
      id: mediaId,
      sourceId: "d8zw",
      externalId,
      kind: "novel",
      title,
      coverUrl: resolveD8zwUrl(coverRaw),
      coverReferer: `${SITE_BASE}/`,
      authors,
      tags: [],
      summary: summary || undefined,
      status: parseStatus(statusRaw),
      updatedAt: parseTimestamp(updatedRaw, now),
    },
    chapters,
    pageCount: parseD8zwPageCount(html) ?? 1,
  };
}

function articleText(html: string): string | undefined {
  return html.match(/<article\b[^>]*>([\s\S]*?)<\/article>/i)?.[1];
}

function parseD8zwContentPageCount(html: string): number {
  const article = articleText(html);
  if (!article) return 1;
  const match = article.match(/第[\(（]\s*\d+\s*\/\s*(\d+)\s*[\)）]页/);
  if (!match) return 1;
  const total = Number.parseInt(match[1], 10);
  return Number.isFinite(total) && total > 0 ? total : 1;
}

/** Split a chapter page into reader blocks while dropping page labels and site chrome. */
export function parseD8zwContentHtml(html: string): NovelBlock[] {
  const article = articleText(html);
  if (!article) return [];
  const withoutUi = article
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
    .filter((line) => !/^第[\(（]\s*\d+\s*\/\s*\d+\s*[\)）]页$/.test(line))
    .map((line) => ({ type: "text" as const, text: line }));
}

function emptyContentError(): Error {
  const error = new Error(NOVEL_CONTENT_EMPTY) as Error & { code: string };
  error.code = NOVEL_CONTENT_EMPTY;
  return error;
}

export function createD8zwSource(
  transport: HttpTransport = nativeHttpTransport,
): SourceAdapter {
  async function fetchHtml(url: string, referer = `${SITE_BASE}/`): Promise<string> {
    const response = await transport.fetch({
      url,
      method: "GET",
      headers: { ...D8ZW_HEADERS, Referer: referer },
      timeoutMs: 15_000,
    });
    if (response.status < 200 || response.status >= 300) {
      throw httpStatusError(response.status, url);
    }
    return response.bodyText;
  }

  function listPage(html: string, page: number): PageResult<MediaItem> {
    const items = parseD8zwListHtml(html);
    const hasNext = pageHasNext(html, page, items.length);
    return {
      items,
      hasNext,
      nextCursor: hasNext ? String(page + 1) : undefined,
    };
  }

  async function searchPage(
    authorOrQuery: string,
    cursor?: string,
  ): Promise<PageResult<MediaItem>> {
    const keyword = authorOrQuery.trim();
    if (!keyword) return { items: [], hasNext: false };
    const page = pageNumber(cursor);
    const url = `${SITE_BASE}/search.php?q=${encodeURIComponent(keyword)}&p=${page}`;
    return listPage(await fetchHtml(url), page);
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

  return {
    id: "d8zw",
    name: "第八中文网",
    kinds: ["novel"] as readonly MediaKind[],
    defaultReferer: `${SITE_BASE}/`,
    browseTabs: ["popular", "updated"],

    async discover(_kind, tab, cursor) {
      const page = pageNumber(cursor);
      const url =
        tab === "updated"
          ? `${SITE_BASE}/lastupdate/${page}.html`
          : `${SITE_BASE}/top/all_0_${page}.html`;
      return listPage(await fetchHtml(url), page);
    },

    async search(_kind, query, cursor, _order) {
      return searchPage(query, cursor);
    },

    async getDetail(externalId): Promise<MediaDetailResult> {
      const bookPath = externalId.trim().replace(/^\/+|\/+$/g, "");
      if (!/^\d+\/\d+$/.test(bookPath)) {
        throw new Error(`Invalid d8zw book id: ${externalId}`);
      }
      const detailUrl = `${SITE_BASE}/${bookPath}/`;
      const detailHtml = await fetchHtml(detailUrl);
      const parsed = parseD8zwDetailHtml(detailHtml, bookPath);

      if (parsed.pageCount <= 1 || parsed.pageCount > MAX_CATALOG_PAGES) {
        return { item: parsed.item, chapters: parsed.chapters };
      }

      try {
        const pages = await Promise.all(
          Array.from({ length: parsed.pageCount - 1 }, (_, index) =>
            fetchHtml(`${SITE_BASE}/${bookPath}/index_${index + 2}.html`, detailUrl),
          ),
        );
        const chunks = [parsed.chapters];
        for (const page of pages) {
          chunks.push(parseD8zwChaptersHtml(page, parsed.item.id, bookPath));
        }
        return { item: parsed.item, chapters: mergeChapters(chunks) };
      } catch {
        // Keep the first catalog page when a later page is unavailable.
        return { item: parsed.item, chapters: parsed.chapters };
      }
    },

    async getNovelContent(chapterExternalId) {
      const chapterPath = chapterExternalId.trim().replace(/^\/+|\/+$/g, "");
      if (!/^\d+\/\d+\/\d+$/.test(chapterPath)) {
        throw new Error(`Invalid d8zw chapter id: ${chapterExternalId}`);
      }
      const bookPath = chapterPath.split("/").slice(0, 2).join("/");
      const chapterUrl = `${SITE_BASE}/${chapterPath}.html`;
      const referer = `${SITE_BASE}/${bookPath}/`;
      const firstHtml = await fetchHtml(chapterUrl, referer);
      const totalPages = parseD8zwContentPageCount(firstHtml);
      if (totalPages > MAX_CHAPTER_PAGES) {
        throw new Error(`Unexpected d8zw chapter page count: ${totalPages}`);
      }

      const rest = await Promise.all(
        Array.from({ length: totalPages - 1 }, (_, index) =>
          fetchHtml(`${SITE_BASE}/${chapterPath}_${index + 2}.html`, referer),
        ),
      );
      const blocks = [firstHtml, ...rest].flatMap(parseD8zwContentHtml);
      if (blocks.length === 0) throw emptyContentError();
      return blocks;
    },

    async getAuthorWorks(authorId, cursor) {
      return searchPage(authorId, cursor);
    },
  };
}
