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

const SITE_BASE = "https://www.dingdian-xiaoshuo.com";
const PAGE_SIZE = 10;

const DINGDIAN_HEADERS: Record<string, string> = {
  "User-Agent": DEFAULT_USER_AGENT,
  Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
  "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8",
};

/**
 * The search endpoint is a JSONP endpoint whose `b` argument obfuscates the
 * keyword with the site's own small substitution alphabet. The server accepts
 * any alphabet characters around each transformed character, so a fixed pad
 * keeps request URLs deterministic while staying compatible with the script.
 */
const SEARCH_ALPHABET = "KXhw7UT1B0a9kQDKZsjIASmOezxYG4CHo5Jyfg2b8FLpEvRr3WtVnlqMidu6cN";
const SEARCH_PADDING = "K";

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
    .replace(/&lt;br\s*\/?&gt;/gi, " ")
    .replace(/&lt;\/?[a-z][^&]*?&gt;/gi, " ")
    .replace(/\u00a0/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Inline titles must not gain a space where the site inserted a highlight tag. */
function cleanInlineText(raw: string): string {
  return decodeHtmlEntities(raw.replace(/<[^>]*>/g, ""))
    .replace(/\u00a0/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function htmlToReaderText(raw: string): string {
  return decodeHtmlEntities(
    raw
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/(?:p|div|li)>/gi, "\n")
      .replace(/<[^>]*>/g, ""),
  )
    .replace(/\u00a0/g, " ")
    .replace(/[ \t]+\n/g, "\n")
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

function resolveDingdianUrl(raw?: string): string {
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

function bookSlugFromHref(href: string): string | undefined {
  const path = pathOfHref(href);
  const match = path?.match(/^\/n\/([^/]+)\/?$/);
  if (!match) return undefined;
  const slug = safeDecodeUriComponent(match[1]);
  return slug && slug !== "xiaoshuo.html" ? slug : undefined;
}

function chapterPathFromHref(href: string): { slug: string; chapterId: string } | undefined {
  const path = pathOfHref(href);
  const match = path?.match(/^\/n\/([^/]+)\/([^/]+)\.html$/);
  if (!match || match[2] === "xiaoshuo") return undefined;
  const slug = safeDecodeUriComponent(match[1]);
  const chapterId = safeDecodeUriComponent(match[2]);
  return slug && chapterId ? { slug, chapterId } : undefined;
}

function firstAnchor(fragment: string | undefined): { href: string; inner: string } | undefined {
  if (!fragment) return undefined;
  const match = fragment.match(/<a\b[^>]*>([\s\S]*?)<\/a>/i);
  if (!match) return undefined;
  return { href: extractAttr(openingTag(match[0]), "href") ?? "", inner: match[1] };
}

function firstBookAnchor(fragment: string): { href: string; inner: string } | undefined {
  for (const heading of fragment.matchAll(/<h[1-3]\b[^>]*>([\s\S]*?)<\/h[1-3]>/gi)) {
    const anchor = firstAnchor(heading[1]);
    if (anchor && bookSlugFromHref(anchor.href)) return anchor;
  }
  return undefined;
}

function categoryFromHref(href: string, name: string): NamedRef | undefined {
  const path = pathOfHref(href);
  const match = path?.match(/^\/category\/(\d+)(?:_\d+)?\.html$/);
  const cleaned = cleanText(name);
  if (!match || !cleaned) return undefined;
  return { id: match[1], name: cleaned };
}

function categoryTagFromBreadcrumb(html: string): NamedRef | undefined {
  const breadcrumb = html.match(
    /<div\b[^>]*class="[^"]*\bbreadcrumb\b[^"]*"[^>]*>([\s\S]*?)<\/div>/i,
  )?.[1];
  if (!breadcrumb) return undefined;
  for (const match of breadcrumb.matchAll(/<a\b[^>]*>([\s\S]*?)<\/a>/gi)) {
    const href = extractAttr(openingTag(match[0]), "href") ?? "";
    const tag = categoryFromHref(href, match[1]);
    if (tag) return tag;
  }
  return undefined;
}

/**
 * Extract the inner HTML of every balanced element whose class contains the
 * given token. A plain lazy regex cannot be used here: homepage book boxes
 * contain nested `div.pic` elements.
 */
function extractElementBlocks(html: string, tagName: string, classToken: string): string[] {
  const blocks: string[] = [];
  const openTagRe = new RegExp(
    `<${tagName}\\b[^>]*\\bclass\\s*=\\s*["'][^"']*\\b${classToken}\\b[^"']*["'][^>]*>`,
    "gi",
  );
  let match: RegExpExecArray | null;

  while ((match = openTagRe.exec(html)) !== null) {
    const openEnd = match.index + match[0].length;
    const scanRe = new RegExp(`<\\/?${tagName}\\b`, "gi");
    scanRe.lastIndex = openEnd;
    let depth = 1;
    let closeStart = html.length;
    let scan: RegExpExecArray | null;

    while ((scan = scanRe.exec(html)) !== null) {
      if (scan[0].startsWith("</")) depth -= 1;
      else depth += 1;
      if (depth === 0) {
        closeStart = scan.index;
        break;
      }
    }

    blocks.push(html.slice(openEnd, closeStart));
    openTagRe.lastIndex = closeStart;
  }

  return blocks;
}

function parseCategoryNav(html: string): NamedRef[] {
  const tags: NamedRef[] = [];
  const seen = new Set<string>();
  for (const match of html.matchAll(/<a\b[^>]*>([\s\S]*?)<\/a>/gi)) {
    const href = extractAttr(openingTag(match[0]), "href") ?? "";
    const tag = categoryFromHref(href, match[1]);
    if (!tag?.id || seen.has(tag.id)) continue;
    seen.add(tag.id);
    tags.push(tag);
  }
  return tags;
}

function parseStatus(raw: string): MediaItem["status"] {
  if (raw.includes("完结") || raw.includes("完本")) return "completed";
  if (raw.includes("连载")) return "ongoing";
  return "unknown";
}

function parseSummary(raw: string): string | undefined {
  const text = cleanText(raw)
    .replace(/^简介[：:]\s*/, "")
    .replace(/^\/?\s*>\s*/, "")
    .trim();
  return text || undefined;
}

function coverFromCard(cardHtml: string): string {
  const tag = cardHtml.match(/<img\b[^>]*>/i)?.[0] ?? "";
  return resolveDingdianUrl(
    extractAttr(tag, "data-original") ??
      extractAttr(tag, "data-src") ??
      extractAttr(tag, "data-lazy-src") ??
      extractAttr(tag, "src"),
  );
}

function authorFromCard(cardHtml: string): NamedRef[] {
  const html =
    cardHtml.match(/<span\b[^>]*itemprop="author"[^>]*>([\s\S]*?)<\/span>/i)?.[1] ??
    cardHtml.match(/<span\b[^>]*class="[^"]*\bauthor\b[^"]*"[^>]*>([\s\S]*?)<\/span>/i)?.[1] ??
    "";
  const name = cleanText(html);
  return name ? [{ name }] : [];
}

function summaryFromCard(cardHtml: string): string | undefined {
  const match = cardHtml.match(
    /<p\b[^>]*class="[^"]*\bdescription\b[^"]*"[^>]*>([\s\S]*?)<\/p>/i,
  ) ?? cardHtml.match(/<p\b[^>]*itemprop="description"[^>]*>([\s\S]*?)<\/p>/i);
  return match ? parseSummary(match[1]) : undefined;
}

function makeItem(
  slug: string,
  title: string,
  coverUrl: string,
  authors: NamedRef[],
  tags: NamedRef[],
  summary: string | undefined,
  status: MediaItem["status"],
  now: number,
): MediaItem {
  return {
    id: `dingdian_xiaoshuo:${slug}`,
    sourceId: "dingdian_xiaoshuo",
    externalId: slug,
    kind: "novel",
    title,
    coverUrl,
    coverReferer: `${SITE_BASE}/`,
    authors,
    tags,
    summary,
    status,
    updatedAt: now,
  };
}

function parseSingleCard(
  cardHtml: string,
  now: number,
  categoryTag?: NamedRef,
): MediaItem | undefined {
  const anchor = firstBookAnchor(cardHtml);
  if (!anchor) return undefined;
  const slug = bookSlugFromHref(anchor.href);
  if (!slug) return undefined;

  const imgAlt = extractAttr(cardHtml.match(/<img\b[^>]*>/i)?.[0] ?? "", "alt");
  const title = cleanInlineText(anchor.inner) || cleanInlineText(imgAlt ?? "") || slug;
  return makeItem(
    slug,
    title,
    coverFromCard(cardHtml),
    authorFromCard(cardHtml),
    categoryTag ? [categoryTag] : [],
    summaryFromCard(cardHtml),
    "unknown",
    now,
  );
}

function parseListItems(
  listHtml: string,
  now: number,
  categoryTag?: NamedRef,
): MediaItem[] {
  const items: MediaItem[] = [];
  for (const match of listHtml.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/gi)) {
    const anchor = firstAnchor(match[1]);
    if (!anchor) continue;
    const slug = bookSlugFromHref(anchor.href);
    if (!slug) continue;
    const title = cleanInlineText(anchor.inner);
    if (!title) continue;
    const authorHtml = match[1].match(
      /<span\b[^>]*class="[^"]*\bauthor\b[^"]*"[^>]*>([\s\S]*?)<\/span>/i,
    )?.[1];
    const authorName = cleanText(authorHtml ?? "");
    items.push(
      makeItem(
        slug,
        title,
        "",
        authorName ? [{ name: authorName }] : [],
        categoryTag ? [categoryTag] : [],
        undefined,
        "unknown",
        now,
      ),
    );
  }
  return items;
}

/** Parse the cards shared by search, category listings, and the homepage. */
export function parseDingdianListHtml(html: string, now = Date.now()): MediaItem[] {
  const items: MediaItem[] = [];
  const seen = new Set<string>();
  const append = (candidate: MediaItem | undefined) => {
    if (!candidate || seen.has(candidate.externalId)) return;
    seen.add(candidate.externalId);
    items.push(candidate);
  };

  const homepageMode = html.includes("pic_txt_list");
  const navTags = homepageMode ? parseCategoryNav(html) : [];
  const navTagByName = new Map(navTags.map((tag) => [tag.name, tag]));
  const fallbackTag = homepageMode ? undefined : categoryTagFromBreadcrumb(html);

  for (const box of extractElementBlocks(html, "div", "box")) {
    if (homepageMode && box.includes("pic_txt_list")) {
      const categoryName = cleanText(
        box.match(/<h2\b[^>]*class="[^"]*\btitle\b[^"]*"[^>]*>([\s\S]*?)<\/h2>/i)?.[1] ?? "",
      );
      const categoryTag = navTagByName.get(categoryName);

      const featured = extractElementBlocks(box, "div", "pic_txt_list")[0];
      if (featured) append(parseSingleCard(featured, now, categoryTag));
      for (const list of extractElementBlocks(box, "ul", "list")) {
        for (const item of parseListItems(list, now, categoryTag)) append(item);
      }
      continue;
    }

    append(parseSingleCard(box, now, fallbackTag));
  }

  return items;
}

/** Category and search pages show the current/total page as `10/27483`. */
export function parseDingdianPageCount(html: string): number | undefined {
  const match = html.match(
    /<li\b[^>]*class="[^"]*\btotalpages\b[^"]*"[^>]*>\s*\d+\s*\/\s*(\d+)\s*<\/li>/i,
  );
  if (!match) return undefined;
  const total = Number.parseInt(match[1], 10);
  return Number.isFinite(total) && total > 0 ? total : undefined;
}

function decodeJsonpResponse(bodyText: string): unknown {
  const trimmed = bodyText.trim().replace(/^\uFEFF/, "");
  const match = trimmed.match(/^[A-Za-z_$][\w$]*\s*\(([\s\S]*)\)\s*;?$/);
  const jsonText = match ? match[1] : trimmed;
  try {
    return JSON.parse(jsonText) as unknown;
  } catch {
    throw new Error("Unexpected dingdian search response");
  }
}

export function parseDingdianSearchResponse(bodyText: string, now = Date.now()): MediaItem[] {
  const payload = decodeJsonpResponse(bodyText);
  if (!payload || typeof payload !== "object") return [];
  const content = (payload as { content?: unknown }).content;
  if (typeof content !== "string" || !content.trim()) return [];
  return parseDingdianListHtml(content, now);
}

export function parseDingdianChaptersHtml(
  html: string,
  mediaId: string,
  slug: string,
): Chapter[] {
  const chapters: Chapter[] = [];
  const seen = new Set<string>();

  for (const match of html.matchAll(/<a\b[^>]*>([\s\S]*?)<\/a>/gi)) {
    const href = extractAttr(openingTag(match[0]), "href") ?? "";
    const chapterPath = chapterPathFromHref(href);
    if (!chapterPath || chapterPath.slug !== slug) continue;
    const externalId = `${slug}/${chapterPath.chapterId}`;
    if (seen.has(externalId)) continue;
    const title = cleanInlineText(match[1]) || chapterPath.chapterId;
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

export interface ParsedDingdianDetail {
  item: MediaItem;
  chapters: Chapter[];
  catalogPath?: string;
}

export function parseDingdianDetailHtml(
  html: string,
  slug: string,
  now = Date.now(),
): ParsedDingdianDetail {
  const mediaId = `dingdian_xiaoshuo:${slug}`;
  const titleNode =
    html.match(/<h1\b[^>]*class="[^"]*\btitle\b[^"]*"[^>]*>([\s\S]*?)<\/h1>/i)?.[1] ??
    html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i)?.[1] ??
    "";
  const title = cleanInlineText(titleNode) || slug;
  const box = extractElementBlocks(html, "div", "box")[0] ?? html;
  const authors = authorFromCard(box);
  const summaryNode =
    box.match(/<p\b[^>]*class="[^"]*\bdescription\b[^"]*"[^>]*>([\s\S]*?)<\/p>/i)?.[1] ??
    box.match(/<p\b[^>]*itemprop="description"[^>]*>([\s\S]*?)<\/p>/i)?.[1];
  const statusNode = box.match(/状态[：:]\s*([^<]*)/i)?.[1] ?? "";
  const categoryTag = categoryTagFromBreadcrumb(html);
  const catalogAnchor = html.match(
    /<a\b[^>]*class="[^"]*\bbutton\b[^"]*"[^>]*>([\s\S]*?)<\/a>/i,
  );
  const catalogPath = catalogAnchor
    ? extractAttr(openingTag(catalogAnchor[0]), "href")
    : html.match(/href="([^"]*\/xiaoshuo\.html)"/i)?.[1];

  return {
    item: makeItem(
      slug,
      title,
      coverFromCard(box),
      authors,
      categoryTag ? [categoryTag] : [],
      summaryNode ? parseSummary(summaryNode) : undefined,
      parseStatus(cleanText(statusNode)),
      now,
    ),
    chapters: parseDingdianChaptersHtml(html, mediaId, slug),
    catalogPath,
  };
}

function stripSiteHints(line: string): boolean {
  return /(?:顶点小说网|dingdian-xiaoshuo\.com|请记住本站|最新章节请)/i.test(line);
}

/** Extract reader paragraphs from a chapter page, dropping page labels and site chrome. */
export function parseDingdianContentHtml(html: string): NovelBlock[] {
  const content =
    html.match(/<div\b[^>]*\bid="content"[^>]*>([\s\S]*?)<\/div>/i)?.[1] ??
    html.match(/<div\b[^>]*\bitemprop="articleBody"[^>]*>([\s\S]*?)<\/div>/i)?.[1];
  if (!content) return [];

  const headline = cleanText(
    html.match(/<h1\b[^>]*class="[^"]*\bheadline\b[^"]*"[^>]*>([\s\S]*?)<\/h1>/i)?.[1] ?? "",
  );
  const withoutUi = content
    .replace(/<script\b[\s\S]*?<\/script>/gi, "")
    .replace(/<style\b[\s\S]*?<\/style>/gi, "")
    .replace(/<svg\b[\s\S]*?<\/svg>/gi, "")
    .replace(/<!--[\s\S]*?-->/g, "");

  const paragraphs: string[] = [];
  for (const match of withoutUi.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi)) {
    const text = htmlToReaderText(match[1]);
    if (text) paragraphs.push(text);
  }
  if (paragraphs.length === 0) {
    for (const line of htmlToReaderText(withoutUi).split("\n")) {
      const text = line.trim();
      if (text) paragraphs.push(text);
    }
  }

  const normalizeTitle = (value: string) =>
    value
      .replace(/\s+/g, "")
      .replace(/[（(]\s*[)）]\s*$/, "")
      .replace(/[：:]\s*$/, "");
  if (
    headline &&
    paragraphs.length > 0 &&
    normalizeTitle(paragraphs[0]) === normalizeTitle(headline)
  ) {
    paragraphs.shift();
  }

  return paragraphs
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .filter((line) => !/^第[（(]\s*\d+\s*[\/／]\s*\d+\s*[)）]\s*页$/.test(line))
    .filter((line) => !stripSiteHints(line))
    .map((line) => ({ type: "text" as const, text: line }));
}

/** Obfuscate the search keyword exactly like the site's inline `base64()` helper. */
export function encodeDingdianSearchKeyword(keyword: string): string {
  let encoded = "";
  for (const char of encodeURI(keyword)) {
    const index = SEARCH_ALPHABET.indexOf(char);
    const transformed = index < 0 ? char : SEARCH_ALPHABET[(index + 3) % SEARCH_ALPHABET.length];
    encoded += `${SEARCH_PADDING}${transformed}${SEARCH_PADDING}`;
  }
  return encoded;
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

function isSafePathSegment(value: string): boolean {
  return value.length > 0 && value !== "." && value !== ".." && !/[\/?#]/.test(value);
}

export function createDingdianXiaoshuoSource(
  transport: HttpTransport = nativeHttpTransport,
): SourceAdapter {
  async function fetchHtml(
    url: string,
    referer = `${SITE_BASE}/`,
  ): Promise<string> {
    const response = await transport.fetch({
      url,
      method: "GET",
      headers: { ...DINGDIAN_HEADERS, Referer: referer },
      timeoutMs: 15_000,
    });
    if (response.status < 200 || response.status >= 300) {
      throw httpStatusError(response.status, url);
    }
    return response.bodyText;
  }

  function listPage(html: string, page: number): PageResult<MediaItem> {
    const items = parseDingdianListHtml(html);
    const totalPages = parseDingdianPageCount(html);
    const hasNext =
      totalPages !== undefined ? page < totalPages : items.length >= PAGE_SIZE;
    return {
      items,
      hasNext,
      nextCursor: hasNext ? String(page + 1) : undefined,
    };
  }

  async function searchPage(query: string): Promise<PageResult<MediaItem>> {
    const keyword = query.trim();
    if (!keyword) return { items: [], hasNext: false };
    // The JSONP endpoint returns a small fixed result set and has no sort or
    // page parameters. Cursor and order are intentionally ignored.
    const url =
      `${SITE_BASE}/?c=book&a=search.json2&callback=search` +
      `&keywords=${encodeURIComponent(keyword)}` +
      `&b=${encodeURIComponent(encodeDingdianSearchKeyword(keyword))}`;
    const html = await fetchHtml(url, `${SITE_BASE}/search.html`);
    const items = parseDingdianSearchResponse(html);
    return { items, hasNext: false };
  }

  function categoryUrl(categoryId: string, page: number): string {
    const suffix = page > 1 ? `_${page}` : "";
    return `${SITE_BASE}/category/${categoryId}${suffix}.html`;
  }

  return {
    id: "dingdian_xiaoshuo",
    name: "顶点小说网",
    kinds: ["novel"] as readonly MediaKind[],
    defaultReferer: `${SITE_BASE}/`,
    // Dingdian has no ranking or recent-update index. The homepage is the only
    // site-wide, cross-category feed; category pages are exposed through tags.

    async discover(_kind, _tab, cursor) {
      if (cursor) return { items: [], hasNext: false };
      const html = await fetchHtml(`${SITE_BASE}/`);
      const items = parseDingdianListHtml(html);
      return { items, hasNext: false };
    },

    async search(_kind, query, _cursor, _order) {
      return searchPage(query);
    },

    async getDetail(externalId): Promise<MediaDetailResult> {
      const slug = externalId.trim().replace(/^\/+|\/+$/g, "");
      if (!isSafePathSegment(slug)) {
        throw new Error(`Invalid dingdian book id: ${externalId}`);
      }
      const detailUrl = `${SITE_BASE}/n/${encodeURIComponent(slug)}/`;
      const detailHtml = await fetchHtml(detailUrl);
      const parsed = parseDingdianDetailHtml(detailHtml, slug);

      let chapters = parsed.chapters;
      try {
        const catalogUrl = resolveDingdianUrl(
          parsed.catalogPath ?? `/n/${encodeURIComponent(slug)}/xiaoshuo.html`,
        );
        const catalogHtml = await fetchHtml(catalogUrl, detailUrl);
        const catalogChapters = parseDingdianChaptersHtml(
          catalogHtml,
          parsed.item.id,
          slug,
        );
        if (catalogChapters.length > 0) chapters = catalogChapters;
      } catch {
        // Keep the detail metadata when the separate catalog page is
        // temporarily unavailable; the reader can retry opening the work.
      }

      return { item: parsed.item, chapters };
    },

    async getNovelContent(chapterExternalId) {
      const path = chapterExternalId.trim().replace(/^\/+|\/+$/g, "");
      const parts = path.split("/");
      if (parts.length !== 2 || !parts[0] || !parts[1]) {
        throw new Error(`Invalid dingdian chapter id: ${chapterExternalId}`);
      }
      const slug = safeDecodeUriComponent(parts[0]);
      const chapterId = safeDecodeUriComponent(parts[1]);
      if (!isSafePathSegment(slug) || !isSafePathSegment(chapterId)) {
        throw new Error(`Invalid dingdian chapter id: ${chapterExternalId}`);
      }
      const chapterUrl =
        `${SITE_BASE}/n/${encodeURIComponent(slug)}/${encodeURIComponent(chapterId)}.html`;
      const html = await fetchHtml(chapterUrl, `${SITE_BASE}/n/${encodeURIComponent(slug)}/`);
      const blocks = parseDingdianContentHtml(html);
      if (blocks.length === 0) throw emptyContentError();
      return blocks;
    },

    async getAuthorWorks(authorId, _cursor) {
      return searchPage(authorId);
    },

    async getTagWorks(tag, cursor) {
      const categoryId = tag.trim();
      if (!/^\d+$/.test(categoryId)) return { items: [], hasNext: false };
      const page = pageNumber(cursor);
      const html = await fetchHtml(categoryUrl(categoryId, page));
      return listPage(html, page);
    },
  };
}
