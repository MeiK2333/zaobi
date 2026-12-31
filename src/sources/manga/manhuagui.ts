import type { Chapter, ImageAsset, MediaItem, MediaKind, NamedRef } from "../../core/types";
import {
  httpStatusError,
  nativeHttpTransport,
  type HttpTransport,
  type MediaDetailResult,
  type PageResult,
  type SourceAdapter,
} from "../types";
import { decompressFromBase64 } from "./lzstring";

const SITE_BASE = "https://www.manhuagui.com";
const COVER_BASE = "https://cf.mhgui.com/cpic/h";
const IMAGE_CDN = "https://i.hamreus.com";

const MHG_HEADERS: Record<string, string> = {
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
    .replaceAll("&hellip;", "…")
    .trim();
}

function resolveCover(raw?: string, comicId?: string): string {
  if (raw) {
    if (raw.startsWith("//")) return `https:${raw}`;
    if (raw.startsWith("http://") || raw.startsWith("https://")) return raw;
  }
  return comicId ? `${COVER_BASE}/${comicId}.jpg` : "";
}

function baseEncode(value: number, radix: number): string {
  const prefix = value < radix ? "" : baseEncode(Math.floor(value / radix), radix);
  const rem = value % radix;
  return prefix + (rem > 35 ? String.fromCharCode(rem + 29) : rem.toString(36));
}

interface ManhuaguiImgData {
  path: string;
  files: string[];
  sl?: {
    e?: number | string;
    m?: string;
  };
}

/**
 * Safely unpack Manhuagui's Dean-Edwards + LZString chapter script without `eval`.
 */
export function parseManhuaguiChapterHtml(html: string): ImageAsset[] {
  const packedMatch = html.match(
    /\}\('((?:\\.|[^'\\])*)'\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*'([^']+)'\['\\x73\\x70\\x6c\\x69\\x63'\]\('\\x7c'\)/,
  );
  if (!packedMatch) return [];

  const template = packedMatch[1].replace(/\\'/g, "'").replace(/\\\\/g, "\\");
  const radix = Number.parseInt(packedMatch[2], 10);
  const count = Number.parseInt(packedMatch[3], 10);
  const dict = decompressFromBase64(packedMatch[4]).split("|");

  const table = new Map<string, string>();
  for (let i = 0; i < count; i++) {
    const key = baseEncode(i, radix);
    table.set(key, dict[i] || key);
  }

  const unpacked = template.replace(/\b\w+\b/g, (word) => table.get(word) ?? word);
  const jsonMatch = unpacked.match(/SMH\.imgData\((\{[\s\S]*?\})\)\.preInit/);
  if (!jsonMatch?.[1]) return [];

  const data = JSON.parse(jsonMatch[1]) as ManhuaguiImgData;
  const query =
    data.sl?.e !== undefined && data.sl?.m
      ? `?e=${encodeURIComponent(String(data.sl.e))}&m=${encodeURIComponent(data.sl.m)}`
      : "";
  const encodedPath = data.path
    .split("/")
    .map((seg) => encodeURIComponent(seg))
    .join("/");

  return (data.files ?? []).map((file) => ({
    url: `${IMAGE_CDN}${encodedPath}${encodeURIComponent(file)}${query}`,
    referer: `${SITE_BASE}/`,
  }));
}

export function parseManhuaguiRankHtml(html: string): MediaItem[] {
  const items: MediaItem[] = [];
  const seen = new Set<string>();
  const rowRe = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;

  for (const match of html.matchAll(rowRe)) {
    const row = match[1];
    const titleMatch = row.match(/<td[^>]*class="rank-title"[^>]*>[\s\S]*?<a\s+href="\/comic\/(\d+)\/"[^>]*>([^<]+)<\/a>/i);
    if (!titleMatch) continue;

    const comicId = titleMatch[1];
    if (seen.has(comicId)) continue;
    seen.add(comicId);

    const title = decodeEntities(titleMatch[2]);
    const authors: NamedRef[] = [];
    for (const am of row.matchAll(/<a\s+href="\/author\/(\d+)\/"[^>]*>([^<]+)<\/a>/gi)) {
      authors.push({ id: am[1], name: decodeEntities(am[2]) });
    }
    const status: MediaItem["status"] = row.includes("完结")
      ? "completed"
      : row.includes("连载")
        ? "ongoing"
        : "unknown";

    items.push({
      id: `manhuagui:${comicId}`,
      sourceId: "manhuagui",
      externalId: comicId,
      kind: "manga",
      title,
      coverUrl: resolveCover(undefined, comicId),
      coverReferer: `${SITE_BASE}/`,
      authors,
      tags: [],
      status,
      updatedAt: Date.now(),
    });
  }

  return items;
}

export function parseManhuaguiSearchHtml(html: string): MediaItem[] {
  const items: MediaItem[] = [];
  const seen = new Set<string>();
  const liRe = /<li\s+class="cf"[^>]*>([\s\S]*?)<\/li>/gi;

  for (const match of html.matchAll(liRe)) {
    const li = match[1];
    const linkMatch = li.match(/<a\s+class="bcover"\s+href="\/comic\/(\d+)\/"\s+title="([^"]+)"/i);
    if (!linkMatch) continue;

    const comicId = linkMatch[1];
    if (seen.has(comicId)) continue;
    seen.add(comicId);

    const title = decodeEntities(linkMatch[2]);
    const imgMatch = li.match(/<img[^>]+(?:data-src|src)="([^"]+)"/i);
    const authors: NamedRef[] = [];
    for (const am of li.matchAll(/<a\s+href="\/author\/(\d+)\/"[^>]*>([^<]+)<\/a>/gi)) {
      authors.push({ id: am[1], name: decodeEntities(am[2]) });
    }
    const status: MediaItem["status"] = li.includes("完结")
      ? "completed"
      : li.includes("连载")
        ? "ongoing"
        : "unknown";

    items.push({
      id: `manhuagui:${comicId}`,
      sourceId: "manhuagui",
      externalId: comicId,
      kind: "manga",
      title,
      coverUrl: resolveCover(imgMatch?.[1], comicId),
      coverReferer: `${SITE_BASE}/`,
      authors,
      tags: [],
      status,
      updatedAt: Date.now(),
    });
  }

  return items;
}

export function parseManhuaguiDetailHtml(comicId: string, html: string): MediaDetailResult {
  const titleMatch = html.match(/<h1>([^<]+)<\/h1>/i);
  const title = titleMatch ? decodeEntities(titleMatch[1]) : `#${comicId}`;

  const coverMatch = html.match(/class="hcover"[\s\S]*?<img[^>]+src="([^"]+)"/i);
  const coverUrl = resolveCover(coverMatch?.[1], comicId);

  const introMatch = html.match(/id="intro-all"[^>]*>([\s\S]*?)<\/div>/i);
  const summary = introMatch
    ? decodeEntities(introMatch[1].replace(/<[^>]+>/g, " ").replace(/\s+/g, " "))
    : undefined;

  const authors: NamedRef[] = [];
  for (const am of html.matchAll(/<a\s+href="\/author\/(\d+)\/"[^>]*title="([^"]+)"/gi)) {
    if (!authors.some((a) => a.id === am[1])) {
      authors.push({ id: am[1], name: decodeEntities(am[2]) });
    }
  }

  const tags: NamedRef[] = [];
  for (const tm of html.matchAll(/<a\s+href="\/list\/([a-z0-9]+)\/"[^>]*title="([^"]+)"/gi)) {
    if (!tags.some((t) => t.id === tm[1])) {
      tags.push({ id: tm[1], name: decodeEntities(tm[2]) });
    }
  }

  // Decompress hidden __VIEWSTATE chapter list if present on mature titles
  let chapterScope = html;
  const vsMatch = html.match(/id="__VIEWSTATE"[^>]*value="([^"]+)"/i);
  if (vsMatch?.[1]) {
    const decoded = decompressFromBase64(vsMatch[1]);
    if (decoded) chapterScope = decoded;
  }

  // Extract chapter links inside `.chapter-list` (or full scope), preserving ascending reading order
  const listBlocks = [...chapterScope.matchAll(/<div\s+class="chapter-list[^"]*"[^>]*>([\s\S]*?)<\/div>/gi)];
  const rawChapters: Array<{ href: string; title: string }> = [];
  const seen = new Set<string>();

  const collectFrom = (chunk: string, reverseOrder: boolean) => {
    const found: Array<{ href: string; title: string }> = [];
    for (const cm of chunk.matchAll(/<a\s+href="(\/comic\/\d+\/\d+\.html)"[^>]*title="([^"]+)"/gi)) {
      found.push({ href: cm[1], title: decodeEntities(cm[2]) });
    }
    const ordered = reverseOrder ? found.reverse() : found;
    for (const entry of ordered) {
      if (seen.has(entry.href)) continue;
      seen.add(entry.href);
      rawChapters.push(entry);
    }
  };

  if (listBlocks.length > 0) {
    for (const block of listBlocks) {
      // Manhuagui lists chapters newest-first within each UL block
      collectFrom(block[1], true);
    }
  } else {
    collectFrom(chapterScope, false);
  }

  const chapters: Chapter[] = rawChapters.map((entry, idx) => {
    const chId = entry.href.match(/\/(\d+)\.html$/)?.[1] ?? String(idx + 1);
    return {
      id: `manhuagui:${comicId}:${chId}`,
      mediaId: `manhuagui:${comicId}`,
      externalId: entry.href,
      index: idx,
      title: entry.title,
    };
  });

  const item: MediaItem = {
    id: `manhuagui:${comicId}`,
    sourceId: "manhuagui",
    externalId: comicId,
    kind: "manga",
    title,
    coverUrl,
    coverReferer: `${SITE_BASE}/`,
    authors,
    tags,
    summary: summary || undefined,
    status: html.includes("已完结") ? "completed" : html.includes("连载中") ? "ongoing" : "unknown",
    updatedAt: Date.now(),
  };

  return { item, chapters };
}

export function createManhuaguiSource(transport: HttpTransport = nativeHttpTransport): SourceAdapter {
  async function fetchHtml(url: string, referer?: string): Promise<string> {
    const response = await transport.fetch({
      url,
      method: "GET",
      headers: {
        ...MHG_HEADERS,
        ...(referer ? { Referer: referer } : {}),
      },
      timeoutMs: 15_000,
    });
    if (response.status < 200 || response.status >= 300) {
      throw httpStatusError(response.status, url);
    }
    return response.bodyText;
  }

  return {
    id: "manhuagui",
    name: "漫画柜",
    kinds: ["manga"] as readonly MediaKind[],
    defaultReferer: `${SITE_BASE}/`,
    browseTabs: ["daily", "weekly"],
    searchOrders: ["latest", "popular"],

    async discover(_kind, tab) {
      const url = tab === "weekly" ? `${SITE_BASE}/rank/week.html` : `${SITE_BASE}/rank/`;
      const html = await fetchHtml(url);
      return {
        items: parseManhuaguiRankHtml(html),
        hasNext: false,
      };
    },

    async search(_kind, query, cursor, order) {
      const page = cursor ? Number.parseInt(cursor, 10) || 1 : 1;
      const encoded = encodeURIComponent(query.trim());
      const sort = order === "popular" ? "_o1" : "";
      const url = `${SITE_BASE}/s/${encoded}${sort}${page > 1 ? `_p${page}` : ""}.html`;
      const html = await fetchHtml(url);
      const items = parseManhuaguiSearchHtml(html);
      const hasNext = html.includes(`_p${page + 1}.html`);
      return {
        items,
        hasNext,
        nextCursor: hasNext ? String(page + 1) : undefined,
      };
    },

    async getDetail(comicId): Promise<MediaDetailResult> {
      const url = `${SITE_BASE}/comic/${encodeURIComponent(comicId)}/`;
      const html = await fetchHtml(url);
      return parseManhuaguiDetailHtml(comicId, html);
    },

    async getMangaPages(chapterExternalId) {
      const path = chapterExternalId.startsWith("/") ? chapterExternalId : `/${chapterExternalId}`;
      const url = `${SITE_BASE}${path}`;
      const html = await fetchHtml(url);
      return parseManhuaguiChapterHtml(html);
    },

    async getAuthorWorks(authorId) {
      const url = `${SITE_BASE}/author/${encodeURIComponent(authorId)}/`;
      const html = await fetchHtml(url);
      return {
        items: parseManhuaguiSearchHtml(html),
        hasNext: false,
      };
    },
  };
}
