import type { Chapter, MediaItem, MediaKind, NamedRef, NovelBlock } from "../../core/types";
import {
  nativeHttpTransport,
  type HttpTransport,
  type MediaDetailResult,
  type PageResult,
  type SourceAdapter,
} from "../types";

const SITE_BASE = "https://www.banshanren.com";

const BSR_HEADERS: Record<string, string> = {
  "User-Agent":
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8",
  Referer: `${SITE_BASE}/`,
};

function decodeEntities(raw: string): string {
  return raw
    .replaceAll("&nbsp;", " ")
    .replaceAll("&amp;", "&")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'")
    .replaceAll("&ldquo;", "“")
    .replaceAll("&rdquo;", "”")
    .replaceAll("&hellip;", "…")
    .replaceAll("&mdash;", "—")
    .trim();
}

function resolveUrl(href: string): string {
  if (!href) return "";
  if (href.startsWith("http://") || href.startsWith("https://")) return href;
  if (href.startsWith("//")) return `https:${href}`;
  return `${SITE_BASE}${href.startsWith("/") ? "" : "/"}${href}`;
}

export function parseBanshanrenCards(html: string): MediaItem[] {
  const items: MediaItem[] = [];
  const seen = new Set<string>();
  const cardRe = /<a\s+[^>]*href="\/novel\/([^"/#?]+)"[^>]*class="[^"]*latest-card[^"]*"[^>]*>([\s\S]*?)<\/a>/gi;

  for (const match of html.matchAll(cardRe)) {
    const slug = decodeURIComponent(match[1]);
    if (seen.has(slug)) continue;
    seen.add(slug);

    const cardHtml = match[2];
    const titleAttr = match[0].match(/title="([^"]+)"/i)?.[1];
    const titleInner = cardHtml.match(/class="latest-title"[^>]*>([\s\S]*?)<\/div>/i)?.[1];
    const title = decodeEntities((titleAttr ?? titleInner ?? slug).replace(/<[^>]+>/g, ""));

    const coverMatch =
      cardHtml.match(/data-src="([^"]+)"/i) ?? cardHtml.match(/<img[^>]+src="([^"]+)"/i);
    const coverUrl = coverMatch?.[1] && !coverMatch[1].includes("loading.jpg")
      ? resolveUrl(coverMatch[1])
      : "";

    const descInner = cardHtml.match(/class="latest-desc"[^>]*>([\s\S]*?)<\/div>/i)?.[1];
    const summary = descInner
      ? decodeEntities(descInner.replace(/<[^>]+>/g, " ").replace(/\s+/g, " "))
      : undefined;

    items.push({
      id: `banshanren:${slug}`,
      sourceId: "banshanren",
      externalId: slug,
      kind: "novel",
      title: title || slug,
      coverUrl,
      coverReferer: `${SITE_BASE}/`,
      authors: [],
      tags: [],
      summary: summary || undefined,
      status: "unknown",
      updatedAt: Date.now(),
    });
  }

  return items;
}

export function parseBanshanrenDetail(slug: string, html: string): MediaDetailResult {
  const h1 = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i)?.[1];
  const ogTitle = html.match(/<meta\s+property="og:title"\s+content="([^"]*)"/i)?.[1];
  const title = decodeEntities(
    (h1 ? h1.replace(/<[^>]+>/g, "") : ogTitle?.replace(/^《([^》]+)》.*$/, "$1") ?? slug).trim(),
  );

  let authorName = "";
  if (ogTitle) {
    const m = ogTitle.match(/^《[^》]+》\s*([^-—]+?)\s*[-—]/);
    if (m?.[1]) authorName = decodeEntities(m[1]);
  }
  const authors: NamedRef[] = authorName ? [{ id: authorName, name: authorName }] : [];

  const ogImage = html.match(/<meta\s+property="og:image"\s+content="([^"]*)"/i)?.[1];
  const coverUrl = ogImage ? resolveUrl(ogImage) : "";

  const ogDesc = html.match(/<meta\s+property="og:description"\s+content="([^"]*)"/i)?.[1];
  const summary = ogDesc ? decodeEntities(ogDesc) : undefined;

  const chapters: Chapter[] = [];
  const seenChapters = new Set<string>();
  const rowRe =
    /<a\s+[^>]*href="(\/novel\/[^"]+\/[^"]+)"[^>]*class="[^"]*dt-cat-row[^"]*"[^>]*>([\s\S]*?)<\/a>/gi;

  for (const match of html.matchAll(rowRe)) {
    const href = match[1];
    if (seenChapters.has(href)) continue;
    seenChapters.add(href);

    const rowInner = match[2];
    const titleAttr = match[0].match(/title="([^"]+)"/i)?.[1];
    const nameSpan = rowInner.match(/class="dt-cat-row-name"[^>]*>([\s\S]*?)<\/span>/i)?.[1];
    const chTitle = decodeEntities((titleAttr ?? nameSpan ?? `#${chapters.length + 1}`).replace(/<[^>]+>/g, ""));
    const chSlug = href.split("/").pop() ?? String(chapters.length + 1);

    chapters.push({
      id: `banshanren:${slug}:${chSlug}`,
      mediaId: `banshanren:${slug}`,
      externalId: href,
      index: chapters.length,
      title: chTitle,
    });
  }

  const item: MediaItem = {
    id: `banshanren:${slug}`,
    sourceId: "banshanren",
    externalId: slug,
    kind: "novel",
    title: title || slug,
    coverUrl,
    coverReferer: `${SITE_BASE}/`,
    authors,
    tags: [],
    summary,
    status: "unknown",
    updatedAt: Date.now(),
  };

  return { item, chapters };
}

export function parseBanshanrenChapter(html: string): NovelBlock[] {
  const articleMatch = html.match(/<article[^>]+id="rdContent"[^>]*>([\s\S]*?)<\/article>/i);
  const scope = articleMatch?.[1] ?? html;

  const blocks: NovelBlock[] = [];
  const paraRe = /<p\s+[^>]*class="[^"]*rd-p[^"]*"[^>]*>([\s\S]*?)<\/p>/gi;
  for (const match of scope.matchAll(paraRe)) {
    // Strip inline paragraph comment button (`<button class="rd-p-cmt">...</button>`)
    const withoutButtons = match[1].replace(/<button[\s\S]*?<\/button>/gi, "");
    const imgMatch = withoutButtons.match(/<img[^>]+(?:data-src|src)="([^"]+)"/i);
    if (imgMatch?.[1]) {
      blocks.push({
        type: "image",
        url: resolveUrl(imgMatch[1]),
        referer: `${SITE_BASE}/`,
      });
    }
    const text = decodeEntities(withoutButtons.replace(/<[^>]+>/g, "").replace(/\s+/g, " "));
    if (text.length > 0) {
      blocks.push({ type: "text", text });
    }
  }

  return blocks;
}

export function createBanshanrenSource(transport: HttpTransport = nativeHttpTransport): SourceAdapter {
  async function fetchHtml(url: string, referer?: string): Promise<string> {
    const response = await transport.fetch({
      url,
      method: "GET",
      headers: {
        ...BSR_HEADERS,
        ...(referer ? { Referer: referer } : {}),
      },
      timeoutMs: 15_000,
    });
    if (response.status < 200 || response.status >= 300) {
      throw new Error(`HTTP ${response.status} from ${url}`);
    }
    return response.bodyText;
  }

  return {
    id: "banshanren",
    name: "搬山人小说",
    kinds: ["novel"] as readonly MediaKind[],
    defaultReferer: `${SITE_BASE}/`,

    async discover(_kind, tab, cursor) {
      const page = cursor ? Number.parseInt(cursor, 10) || 1 : 1;
      const sortCode = tab === "latest" ? 1 : 2;
      const url = `${SITE_BASE}/all/0-0-0-0-0-0-${sortCode}-${page}/`;
      const html = await fetchHtml(url);
      const items = parseBanshanrenCards(html);
      const hasNext = html.includes(`/all/0-0-0-0-0-0-${sortCode}-${page + 1}/`);
      return {
        items,
        hasNext,
        nextCursor: hasNext ? String(page + 1) : undefined,
      };
    },

    async search(_kind, query, cursor) {
      const page = cursor ? Number.parseInt(cursor, 10) || 1 : 1;
      const encoded = encodeURIComponent(query.trim());
      const url =
        page > 1
          ? `${SITE_BASE}/search/index?keyword=${encoded}&page=${page}`
          : `${SITE_BASE}/search/index?keyword=${encoded}`;
      const html = await fetchHtml(url);
      const items = parseBanshanrenCards(html);
      const hasNext = html.includes(`page=${page + 1}`);
      return {
        items,
        hasNext,
        nextCursor: hasNext ? String(page + 1) : undefined,
      };
    },

    async getDetail(slug): Promise<MediaDetailResult> {
      const url = `${SITE_BASE}/novel/${encodeURIComponent(slug)}`;
      const html = await fetchHtml(url);
      return parseBanshanrenDetail(slug, html);
    },

    async getNovelContent(chapterExternalId) {
      const url = resolveUrl(chapterExternalId);
      const html = await fetchHtml(url);
      return parseBanshanrenChapter(html);
    },
  };
}
