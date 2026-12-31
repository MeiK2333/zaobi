import type { Chapter, MediaItem, MediaKind, NamedRef, NovelBlock } from "../../core/types";
import {
  httpStatusError,
  nativeHttpTransport,
  type HttpTransport,
  type MediaDetailResult,
  type PageResult,
  type SourceAdapter,
} from "../types";

const SITE_BASE = "https://www.banshanren.com";
const PAGE_SIZE = 24;

const BANSHANREN_HEADERS: Record<string, string> = {
  "User-Agent":
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8",
  Referer: `${SITE_BASE}/`,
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

/** Convert a chapter paragraph's markup to reader text, dropping comment UI. */
function htmlToReaderText(raw: string): string {
  const withoutUi = raw
    .replace(/<button\b[\s\S]*?<\/button>/gi, "")
    .replace(/<script\b[\s\S]*?<\/script>/gi, "")
    .replace(/<style\b[\s\S]*?<\/style>/gi, "")
    .replace(/<svg\b[\s\S]*?<\/svg>/gi, "");

  return decodeHtmlEntities(
    withoutUi
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/(?:p|div|li)>/gi, "\n")
      .replace(/<[^>]*>/g, ""),
  )
    .replace(/\u00a0/g, " ")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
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

/**
 * Covers are served encrypted under `/image/cover/` and require a browser
 * decryption worker. The same asset is available unencrypted under `/thumb/`,
 * so rewrite to that copy for native image loading.
 */
export function rewriteBanshanrenCoverUrl(raw?: string): string {
  if (!raw) return "";
  const trimmed = raw.trim();
  const absolute = trimmed.startsWith("//") ? `https:${trimmed}` : trimmed;
  return absolute.replace(/\/image\/cover\//, "/thumb/");
}

function parseStatus(raw: string): MediaItem["status"] {
  if (raw.includes("完结")) return "completed";
  if (raw.includes("连载")) return "ongoing";
  return "unknown";
}

function parseDate(raw: string): number | undefined {
  const match = raw.match(/(\d{4})[.\-/](\d{1,2})[.\-/](\d{1,2})/);
  if (!match) return undefined;
  const month = match[2].padStart(2, "0");
  const day = match[3].padStart(2, "0");
  const timestamp = Date.parse(`${match[1]}-${month}-${day}T00:00:00+08:00`);
  return Number.isFinite(timestamp) ? timestamp : undefined;
}

function parseTagIdFromHref(href?: string): string | undefined {
  if (!href) return undefined;
  const match = href.match(/\/all\/([^/]+)\/?/);
  if (!match) return undefined;
  const parts = match[1].split("-");
  const id = parts[5];
  return id && id !== "0" ? id : undefined;
}

function parseAuthors(metaBlock: string): NamedRef[] {
  const authorSpan = metaBlock.match(
    /<span\b[^>]*class="latest-meta-a"[^>]*>([\s\S]*?)<\/span>/i,
  )?.[1];
  if (authorSpan) {
    const name = cleanText(authorSpan);
    return name ? [{ name }] : [];
  }

  const authors: NamedRef[] = [];
  for (const part of cleanText(metaBlock).split("·")) {
    const segment = part.trim();
    if (!segment || /\d+\s*章/.test(segment) || segment.includes("完结") || segment.includes("连载")) {
      continue;
    }
    if (!authors.some((author) => author.name === segment)) {
      authors.push({ name: segment });
    }
  }
  return authors;
}

function parseListTags(inner: string): NamedRef[] {
  const block = inner.match(/<div\b[^>]*class="latest-tags"[^>]*>([\s\S]*?)<\/div>/i)?.[1];
  if (!block) return [];
  const tags: NamedRef[] = [];
  for (const match of block.matchAll(
    /<(?:span|a)\b[^>]*class="latest-tag"[^>]*>([\s\S]*?)<\/(?:span|a)>/gi,
  )) {
    const name = cleanText(match[1]).replace(/^#+\s*/, "");
    if (name && !tags.some((tag) => tag.name === name)) {
      tags.push({ name });
    }
  }
  return tags;
}

/** Parse the `latest-card` list shared by discovery, search, and author pages. */
export function parseBanshanrenListHtml(html: string): MediaItem[] {
  const items: MediaItem[] = [];
  const seen = new Set<string>();
  const cardRe =
    /<a\b[^>]*class="latest-card(?:\s[^"]*)?"[^>]*>([\s\S]*?)<\/a>/gi;

  for (const match of html.matchAll(cardRe)) {
    const tag = openingTag(match[0]);
    const inner = match[1];
    const href = extractAttr(tag, "href") ?? "";
    const slug = href.match(/\/novel\/([^/?#]+)\/?$/)?.[1];
    if (!slug || seen.has(slug)) continue;
    seen.add(slug);

    const titleNode = inner.match(
      /<div\b[^>]*class="latest-title"[^>]*>([\s\S]*?)<\/div>/i,
    )?.[1];
    const title = cleanText(extractAttr(tag, "title") ?? titleNode ?? "") || slug;

    const imgTag = inner.match(/<img\b[^>]*>/i)?.[0] ?? "";
    const coverRaw = extractAttr(imgTag, "data-src") ?? extractAttr(imgTag, "src");

    const descNode = inner.match(
      /<div\b[^>]*class="latest-desc"[^>]*>([\s\S]*?)<\/div>/i,
    )?.[1];
    const metaBlock =
      inner.match(/<div\b[^>]*class="latest-meta"[^>]*>([\s\S]*?)<\/div>/i)?.[1] ?? "";
    const statusNode = metaBlock.match(
      /<span\b[^>]*class="latest-status[^"]*"[^>]*>([\s\S]*?)<\/span>/i,
    )?.[1];
    const status = parseStatus(cleanText(statusNode ?? metaBlock));

    items.push({
      id: `banshanren:${slug}`,
      sourceId: "banshanren",
      externalId: slug,
      kind: "novel",
      title,
      coverUrl: rewriteBanshanrenCoverUrl(coverRaw),
      coverReferer: `${SITE_BASE}/`,
      authors: parseAuthors(metaBlock),
      tags: parseListTags(inner),
      summary: descNode ? cleanText(descNode) || undefined : undefined,
      status,
      updatedAt: Date.now(),
    });
  }

  return items;
}

export function parseBanshanrenTotalPages(html: string): number | undefined {
  const match = html.match(/class="al-jump"[^>]*data-total="(\d+)"/i)?.[1];
  if (!match) return undefined;
  const pages = Number.parseInt(match, 10);
  return Number.isFinite(pages) && pages > 0 ? pages : undefined;
}

function collectChapterAnchors(
  chunk: string,
  mediaId: string,
  volume: string | undefined,
  chapters: Chapter[],
  seen: Set<string>,
): void {
  const anchorRe = /<a\b[^>]*class="dt-ch(?:\s[^"]*)?"[^>]*>[\s\S]*?<\/a>/gi;

  for (const match of chunk.matchAll(anchorRe)) {
    const tag = openingTag(match[0]);
    const href = extractAttr(tag, "href") ?? "";
    const pathMatch = href.match(/\/novel\/([^/?#]+)\/([^/?#]+)/);
    if (!pathMatch) continue;

    const chapterSlug = pathMatch[1];
    const chapterId = pathMatch[2];
    const externalId = `${chapterSlug}/${chapterId}`;
    if (seen.has(externalId)) continue;
    seen.add(externalId);

    const titleNode = match[0].match(
      /<span\b[^>]*class="dt-ch-name"[^>]*>([\s\S]*?)<\/span>/i,
    )?.[1];
    const title = cleanText(extractAttr(tag, "title") ?? titleNode ?? "") || chapterId;
    const dateNode = match[0].match(
      /<span\b[^>]*class="dt-ch-time"[^>]*>([\s\S]*?)<\/span>/i,
    )?.[1];
    const order = Number.parseInt(extractAttr(tag, "data-no") ?? "", 10);
    const index = Number.isFinite(order) && order > 0 ? order - 1 : chapters.length;

    chapters.push({
      id: `${mediaId}:${externalId}`,
      mediaId,
      externalId,
      index,
      title,
      volume,
      publishedAt: dateNode ? parseDate(dateNode) : undefined,
    });
  }
}

/** Parse chapter anchors from a detail page or its full catalog fragment. */
export function parseBanshanrenChaptersHtml(html: string, mediaId: string): Chapter[] {
  const chapters: Chapter[] = [];
  const seen = new Set<string>();
  const starts: number[] = [];
  for (const match of html.matchAll(/<div\b[^>]*class="dt-cat-vol(?:\s[^"]*)?"/gi)) {
    starts.push(match.index ?? 0);
  }

  if (starts.length === 0) {
    collectChapterAnchors(html, mediaId, undefined, chapters, seen);
  } else {
    for (let i = 0; i < starts.length; i++) {
      const chunk = html.slice(starts[i], starts[i + 1] ?? html.length);
      const volumeName = chunk.match(
        /<span\b[^>]*class="dt-cat-vol-name"[^>]*>([\s\S]*?)<\/span>/i,
      )?.[1];
      collectChapterAnchors(
        chunk,
        mediaId,
        cleanText(volumeName ?? "") || undefined,
        chapters,
        seen,
      );
    }
  }

  return chapters.sort((a, b) => a.index - b.index);
}

export interface ParsedBanshanrenDetail {
  item: MediaItem;
  chapters: Chapter[];
  catalogPath?: string;
}

export function parseBanshanrenDetailHtml(
  slug: string,
  html: string,
): ParsedBanshanrenDetail {
  const itemId = `banshanren:${slug}`;
  const titleNode = html.match(
    /<h1\b[^>]*class="dt-title"[^>]*>([\s\S]*?)<\/h1>/i,
  )?.[1];
  const title = cleanText(titleNode ?? "") || slug;

  const authorAnchor = html.match(
    /<a\b[^>]*class="dt-author"[^>]*>([\s\S]*?)<\/a>/i,
  );
  const authorHref = authorAnchor ? extractAttr(openingTag(authorAnchor[0]), "href") : undefined;
  const authorName = authorAnchor
    ? cleanText(authorAnchor[1]).replace(/\s*·\s*著\s*$/, "").trim()
    : "";
  const authorPath = authorHref?.match(/\/author\/([^/?#]+)/)?.[1];
  const authors: NamedRef[] = authorName
    ? [{ id: authorPath ? safeDecodeUriComponent(authorPath) : authorName, name: authorName }]
    : [];

  const tags: NamedRef[] = [];
  const tagBlock =
    html.match(
      /<div\b[^>]*class="latest-tags latest-tags-hero"[^>]*>([\s\S]*?)<\/div>/i,
    )?.[1] ?? "";
  const seenTags = new Set<string>();
  for (const match of tagBlock.matchAll(
    /<a\b[^>]*class="latest-tag"[^>]*>([\s\S]*?)<\/a>/gi,
  )) {
    const href = extractAttr(openingTag(match[0]), "href");
    const name = cleanText(match[1]).replace(/^#+\s*/, "");
    if (!name || seenTags.has(name)) continue;
    seenTags.add(name);
    const tagId = parseTagIdFromHref(href);
    tags.push(tagId ? { id: tagId, name } : { name });
  }

  const summaryNode = html.match(
    /<p\b[^>]*id="dtSummary"[^>]*>([\s\S]*?)<\/p>/i,
  )?.[1];
  const statusNode = html.match(
    /<span\b[^>]*class="dt-status-pill[^"]*"[^>]*>([\s\S]*?)<\/span>/i,
  )?.[1];

  const ogImageTag = html.match(/<meta\b[^>]*property="og:image"[^>]*>/i)?.[0];
  let coverUrl = rewriteBanshanrenCoverUrl(
    ogImageTag ? extractAttr(ogImageTag, "content") : undefined,
  );
  if (!coverUrl) {
    const coverBlock = html.match(
      /<div\b[^>]*class="dt-cover"[^>]*>[\s\S]*?<img\b[^>]*>/i,
    )?.[0];
    const coverImg = coverBlock ? openingTag(coverBlock.slice(coverBlock.lastIndexOf("<img"))) : "";
    coverUrl = rewriteBanshanrenCoverUrl(
      extractAttr(coverImg, "data-src") ?? extractAttr(coverImg, "src"),
    );
  }

  const catalogTag = html.match(
    /<div\b[^>]*class="dt-cat-vols"[^>]*>/i,
  )?.[0];
  const catalogPath = catalogTag ? extractAttr(catalogTag, "data-src") : undefined;

  const chapters = parseBanshanrenChaptersHtml(html, itemId);
  const agoMatch = html.match(/data-ago="(\d+)"/);
  const chapterDates = chapters
    .map((chapter) => chapter.publishedAt)
    .filter((date): date is number => date !== undefined);
  const updatedAt = agoMatch
    ? Number.parseInt(agoMatch[1], 10)
    : chapterDates.length > 0
      ? Math.max(...chapterDates)
      : Date.now();

  const item: MediaItem = {
    id: itemId,
    sourceId: "banshanren",
    externalId: slug,
    kind: "novel",
    title,
    coverUrl,
    coverReferer: `${SITE_BASE}/`,
    authors,
    tags,
    summary: summaryNode ? cleanText(summaryNode) || undefined : undefined,
    status: parseStatus(cleanText(statusNode ?? "")),
    updatedAt,
  };

  return { item, chapters, catalogPath };
}

/** Extract reader paragraphs from a chapter page. */
export function parseBanshanrenContentHtml(html: string): NovelBlock[] {
  const article = html.match(
    /<article\b[^>]*class="rd-content"[^>]*>([\s\S]*?)<\/article>/i,
  )?.[1];
  const scope = article ?? html;
  const blocks: NovelBlock[] = [];

  for (const match of scope.matchAll(
    /<p\b[^>]*class="rd-p(?:\s[^"]*)?"[^>]*>([\s\S]*?)<\/p>/gi,
  )) {
    const text = htmlToReaderText(match[1]);
    if (text) blocks.push({ type: "text", text });
  }

  return blocks;
}

export function createBanshanrenSource(
  transport: HttpTransport = nativeHttpTransport,
): SourceAdapter {
  let cachedTagMap: Map<string, string> | null = null;
  let cachedTagMapExpiresAt = 0;

  async function fetchHtml(url: string, referer?: string): Promise<string> {
    const response = await transport.fetch({
      url,
      method: "GET",
      headers: {
        ...BANSHANREN_HEADERS,
        ...(referer ? { Referer: referer } : {}),
      },
      timeoutMs: 15_000,
    });
    if (response.status < 200 || response.status >= 300) {
      throw httpStatusError(response.status, url);
    }
    return response.bodyText;
  }

  function listPage(html: string, page: number): PageResult<MediaItem> {
    const items = parseBanshanrenListHtml(html);
    const totalPages = parseBanshanrenTotalPages(html);
    const hasNext = totalPages !== undefined ? page < totalPages : items.length >= PAGE_SIZE;
    return {
      items,
      hasNext,
      nextCursor: hasNext ? String(page + 1) : undefined,
    };
  }

  async function searchPage(query: string, cursor?: string, order?: string): Promise<PageResult<MediaItem>> {
    const keyword = query.trim();
    if (!keyword) return { items: [], hasNext: false };
    const page = cursor ? Number.parseInt(cursor, 10) || 1 : 1;
    const sort =
      order === "updated" ? "2"
      : order === "views" ? "3"
      : order === "favorites" ? "4"
      : order === "length" ? "6"
      : "";
    const url =
      `${SITE_BASE}/search/index?keyword=${encodeURIComponent(keyword)}` +
      `${sort ? `&sort=${sort}` : ""}&page=${page}`;
    const html = await fetchHtml(url);
    return listPage(html, page);
  }

  async function resolveTagId(tag: string): Promise<string | undefined> {
    if (/^\d+$/.test(tag)) return tag;
    if (!cachedTagMap || Date.now() > cachedTagMapExpiresAt) {
      const html = await fetchHtml(`${SITE_BASE}/all/0-0-0-0-0-0-1-1/`);
      const map = new Map<string, string>();
      for (const match of html.matchAll(
        /<a\b[^>]*class="latest-tag"[^>]*>([\s\S]*?)<\/a>/gi,
      )) {
        const id = parseTagIdFromHref(extractAttr(openingTag(match[0]), "href"));
        const name = cleanText(match[1]).replace(/^#+\s*/, "");
        if (id && name) map.set(name, id);
      }
      cachedTagMap = map;
      cachedTagMapExpiresAt = Date.now() + 30 * 60 * 1000;
    }
    return cachedTagMap.get(tag);
  }

  return {
    id: "banshanren",
    name: "搬山人",
    kinds: ["novel"] as readonly MediaKind[],
    defaultReferer: `${SITE_BASE}/`,
    browseTabs: ["recommended", "updated"],
    searchOrders: ["relevance", "updated", "views", "favorites", "length"],

    async discover(_kind, tab, cursor) {
      const page = cursor ? Number.parseInt(cursor, 10) || 1 : 1;
      // 5 = 推荐值, 2 = 最近更新
      const sort = tab === "updated" ? 2 : 5;
      const url = `${SITE_BASE}/all/0-0-0-0-0-0-${sort}-${page}/`;
      const html = await fetchHtml(url);
      return listPage(html, page);
    },

    async search(_kind, query, cursor, order) {
      return searchPage(query, cursor, order);
    },

    async getDetail(externalId): Promise<MediaDetailResult> {
      const slug = externalId.trim();
      const detailUrl = `${SITE_BASE}/novel/${encodeURIComponent(slug)}`;
      const detailHtml = await fetchHtml(detailUrl);
      const parsed = parseBanshanrenDetailHtml(slug, detailHtml);

      let chapters = parsed.chapters;
      if (parsed.catalogPath) {
        try {
          const catalogUrl = parsed.catalogPath.startsWith("http")
            ? parsed.catalogPath
            : `${SITE_BASE}${parsed.catalogPath.startsWith("/") ? "" : "/"}${parsed.catalogPath}`;
          const catalogHtml = await fetchHtml(catalogUrl, detailUrl);
          const fullChapters = parseBanshanrenChaptersHtml(catalogHtml, parsed.item.id);
          if (fullChapters.length > 0) chapters = fullChapters;
        } catch {
          // Keep the chapter list embedded in the detail page when the catalog fails.
        }
      }

      return { item: parsed.item, chapters };
    },

    async getNovelContent(chapterExternalId) {
      const path = chapterExternalId.replace(/^\/+/, "");
      const parts = path.split("/");
      if (parts.length !== 2 || !parts[0] || !parts[1]) {
        throw new Error(`Invalid banshanren chapter id: ${chapterExternalId}`);
      }
      const slug = encodeURIComponent(parts[0]);
      const chapterId = encodeURIComponent(parts[1]);
      const url = `${SITE_BASE}/novel/${slug}/${chapterId}`;
      const html = await fetchHtml(url, `${SITE_BASE}/novel/${slug}`);
      return parseBanshanrenContentHtml(html);
    },

    async getAuthorWorks(authorId, cursor) {
      const offset = cursor ? Number.parseInt(cursor, 10) || 0 : 0;
      const url = `${SITE_BASE}/author/${encodeURIComponent(authorId)}`;
      const html = await fetchHtml(url);
      const all = parseBanshanrenListHtml(html);
      const items = all.slice(offset, offset + PAGE_SIZE);
      const nextOffset = offset + items.length;
      const hasNext = nextOffset < all.length;
      return {
        items,
        hasNext,
        nextCursor: hasNext ? String(nextOffset) : undefined,
      };
    },

    async getTagWorks(tag, cursor) {
      const page = cursor ? Number.parseInt(cursor, 10) || 1 : 1;
      const cleaned = tag.trim().replace(/^#+\s*/, "");
      if (!cleaned) return { items: [], hasNext: false };
      const tagId = await resolveTagId(cleaned).catch(() => undefined);
      if (!tagId) return searchPage(cleaned, cursor);
      const url = `${SITE_BASE}/all/0-0-0-0-0-${tagId}-1-${page}/`;
      const html = await fetchHtml(url);
      return listPage(html, page);
    },
  };
}
