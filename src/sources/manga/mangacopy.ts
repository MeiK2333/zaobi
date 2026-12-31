import type { Chapter, ImageAsset, MediaItem, MediaKind, NamedRef } from "../../core/types";
import {
  fetchJson,
  httpStatusError,
  nativeHttpTransport,
  type HttpTransport,
  type MediaDetailResult,
  type PageResult,
  type SourceAdapter,
} from "../types";
import { decryptCopyMangaPayload } from "./aes128cbc";

const SITE_BASE = "https://www.copy5000.com";
const API_BASE = "https://api.copy5000.com/api/v3";
const PAGE_LIMIT = 24;

const COPY_API_HEADERS: Record<string, string> = {
  Accept: "application/json",
  "User-Agent": "COPY/3.0.6",
  source: "copyApp",
  platform: "3",
  version: "3.0.6",
  region: "1",
  Referer: `${SITE_BASE}/`,
};

const COPY_WEB_HEADERS: Record<string, string> = {
  "User-Agent":
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  Referer: `${SITE_BASE}/`,
};

export interface CopyNamedItem {
  name: string;
  path_word?: string;
}

export interface CopyComicRecord {
  name: string;
  path_word: string;
  cover?: string;
  brief?: string;
  author?: CopyNamedItem[];
  theme?: CopyNamedItem[];
  status?: { value?: number; display?: string };
  datetime_updated?: string;
}

interface CopyEnvelope<T> {
  code?: number;
  message?: string;
  results?: T;
}

interface CopyListResults<T> {
  total?: number;
  limit?: number;
  offset?: number;
  list?: T[];
}

interface CopyWebChaptersPayload {
  groups?: Record<
    string,
    {
      name?: string;
      chapters?: Array<{
        id: string;
        name: string;
        type?: number;
      }>;
    }
  >;
}

function parseStatus(status?: { value?: number }): MediaItem["status"] {
  if (status?.value === 0) return "ongoing";
  if (status?.value === 1) return "completed";
  return "unknown";
}

function decodeHtmlEntities(raw: string): string {
  return raw
    .replaceAll("&amp;", "&")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'")
    .trim();
}

export function parseCopyComic(record: CopyComicRecord): MediaItem {
  const authors: NamedRef[] = (record.author ?? []).map((a) => ({
    id: a.path_word ?? a.name,
    name: a.name,
  }));
  const tags: NamedRef[] = (record.theme ?? []).map((tag) => ({
    id: tag.path_word ?? tag.name,
    name: tag.name,
  }));

  return {
    id: `mangacopy:${record.path_word}`,
    sourceId: "mangacopy",
    externalId: record.path_word,
    kind: "manga",
    title: record.name || record.path_word,
    coverUrl: record.cover ?? "",
    coverReferer: `${SITE_BASE}/`,
    authors,
    tags,
    summary: record.brief?.trim() || undefined,
    status: parseStatus(record.status),
    updatedAt: record.datetime_updated ? Date.parse(record.datetime_updated) || Date.now() : Date.now(),
  };
}

export function parseCopyDetailHtml(
  pathWord: string,
  html: string,
): { item: MediaItem; aesKey: string; dnts: string } {
  const keyMatch = html.match(/var\s+(?:ccz|dio|ccy)\s*=\s*'([^']+)'/);
  const aesKey = keyMatch?.[1] ?? "";
  const dntMatch =
    html.match(/id="dnt"[^>]*value="([^"]+)"/) ?? html.match(/value="([^"]+)"[^>]*id="dnt"/);
  const dnts = dntMatch?.[1] ?? "1";

  const titleMatch = html.match(/<h6[^>]*title="([^"]+)"/) ?? html.match(/<h6[^>]*>([^<]+)<\/h6>/);
  const title = titleMatch ? decodeHtmlEntities(titleMatch[1]) : pathWord;

  const coverMatch = html.match(/comicParticulars-left-img[\s\S]*?data-src="([^"]+)"/);
  const coverUrl = coverMatch?.[1] ?? "";

  const authors: NamedRef[] = [];
  for (const m of html.matchAll(/<a\s+href="\/author\/([^"/]+)\/comics"[^>]*>([^<]+)<\/a>/g)) {
    const id = decodeURIComponent(m[1]);
    const name = decodeHtmlEntities(m[2]);
    if (!authors.some((a) => a.id === id)) {
      authors.push({ id, name });
    }
  }

  const tags: NamedRef[] = [];
  for (const m of html.matchAll(/<a\s+href="\/comics\?theme=([^"&]+)"[^>]*>([^<]+)<\/a>/g)) {
    const id = decodeURIComponent(m[1]);
    const name = decodeHtmlEntities(m[2]).replace(/^#/, "");
    if (!tags.some((t) => t.id === id)) {
      tags.push({ id, name });
    }
  }

  const introMatch = html.match(/<p\s+class="intro"[^>]*>([\s\S]*?)<\/p>/);
  const summary = introMatch
    ? decodeHtmlEntities(introMatch[1].replace(/<[^>]+>/g, " ").replace(/\s+/g, " "))
    : undefined;

  const statusText = html.match(/<span>狀態：<\/span>\s*<span[^>]*>([^<]+)<\/span>/)?.[1]?.trim();
  const status: MediaItem["status"] =
    statusText?.includes("完結") || statusText?.includes("完结")
      ? "completed"
      : statusText?.includes("連載") || statusText?.includes("连载")
        ? "ongoing"
        : "unknown";

  return {
    aesKey,
    dnts,
    item: {
      id: `mangacopy:${pathWord}`,
      sourceId: "mangacopy",
      externalId: pathWord,
      kind: "manga",
      title,
      coverUrl,
      coverReferer: `${SITE_BASE}/`,
      authors,
      tags,
      summary: summary || undefined,
      status,
      updatedAt: Date.now(),
    },
  };
}

export function parseCopyWebChapters(
  mediaId: string,
  pathWord: string,
  payload: CopyWebChaptersPayload,
): Chapter[] {
  const groups = payload.groups ?? {};
  const list =
    groups.default?.chapters && groups.default.chapters.length > 0
      ? groups.default.chapters
      : Object.values(groups).flatMap((g) => g.chapters ?? []);

  return list.map((ch, idx) => ({
    id: `${mediaId}:${ch.id}`,
    mediaId,
    externalId: `${pathWord}/${ch.id}`,
    index: idx,
    title: ch.name || `#${idx + 1}`,
  }));
}

export function parseCopyChapterHtml(html: string): ImageAsset[] {
  const keyMatch = html.match(/var\s+(?:cct|ccy|ccz|dio)\s*=\s*'([^']+)'/);
  const contentMatch =
    html.match(/var\s+contentKey\s*=\s*'([^']+)'/) ?? html.match(/contentKey="([^"]+)"/);

  if (!keyMatch?.[1] || !contentMatch?.[1]) {
    return [];
  }

  const decrypted = decryptCopyMangaPayload(keyMatch[1], contentMatch[1]);
  const rawList = JSON.parse(decrypted) as Array<{ url: string }>;
  return rawList
    .filter((entry) => Boolean(entry?.url))
    .map((entry) => ({
      url: entry.url,
      originalUrl: entry.url.replace(/\.c\d+x\./, ".c1500x."),
      referer: `${SITE_BASE}/`,
    }));
}

export function createMangaCopySource(transport: HttpTransport = nativeHttpTransport): SourceAdapter {
  const detailCache = new Map<string, { result: MediaDetailResult; expiresAt: number }>();
  const pagesCache = new Map<string, { pages: ImageAsset[]; expiresAt: number }>();
  const CACHE_TTL_MS = 5 * 60 * 1000;

  async function fetchCopyApiJson<T>(url: string): Promise<T> {
    const envelope = await fetchJson<CopyEnvelope<T>>(transport, url, COPY_API_HEADERS);
    if (envelope.code !== undefined && envelope.code !== 200) {
      throw new Error(envelope.message || `MangaCopy API error ${envelope.code}`);
    }
    if (!envelope.results) {
      throw new Error(`Empty response from ${url}`);
    }
    return envelope.results;
  }

  async function fetchWebText(url: string, extraHeaders?: Record<string, string>): Promise<string> {
    const res = await transport.fetch({
      url,
      method: "GET",
      headers: { ...COPY_WEB_HEADERS, ...extraHeaders },
      timeoutMs: 15_000,
    });
    if (res.status < 200 || res.status >= 300) {
      throw httpStatusError(res.status, url);
    }
    return res.bodyText;
  }

  async function queryComicList(url: string, offset: number): Promise<PageResult<MediaItem>> {
    const results = await fetchCopyApiJson<CopyListResults<CopyComicRecord>>(url);
    const items = (results.list ?? []).map(parseCopyComic);
    const nextOffset = offset + items.length;
    const total = results.total ?? nextOffset;
    return {
      items,
      hasNext: items.length === PAGE_LIMIT && nextOffset < total,
      nextCursor: String(nextOffset),
    };
  }

  return {
    id: "mangacopy",
    name: "拷贝漫画",
    kinds: ["manga"] as readonly MediaKind[],
    defaultReferer: `${SITE_BASE}/`,
    browseTabs: ["popular", "updated"],

    async discover(_kind, tab, cursor) {
      const offset = cursor ? Number.parseInt(cursor, 10) || 0 : 0;
      const ordering = tab === "updated" ? "-datetime_updated" : "-popular";
      const url = `${API_BASE}/comics?free_type=1&limit=${PAGE_LIMIT}&offset=${offset}&ordering=${ordering}&_update=true`;
      return queryComicList(url, offset);
    },

    async search(_kind, query, cursor) {
      const offset = cursor ? Number.parseInt(cursor, 10) || 0 : 0;
      const url = `${API_BASE}/search/comic?format=json&limit=${PAGE_LIMIT}&offset=${offset}&platform=3&q=${encodeURIComponent(query.trim())}`;
      return queryComicList(url, offset);
    },

    async getDetail(pathWord): Promise<MediaDetailResult> {
      const cached = detailCache.get(pathWord);
      if (cached && cached.expiresAt > Date.now() && (cached.result.chapters?.length ?? 0) > 0) {
        return cached.result;
      }

      const encoded = encodeURIComponent(pathWord);
      const detailUrl = `${SITE_BASE}/comic/${encoded}`;
      const detailHtml = await fetchWebText(detailUrl);
      const { item, aesKey, dnts } = parseCopyDetailHtml(pathWord, detailHtml);

      const chaptersRaw = await fetchWebText(`${SITE_BASE}/comicdetail/${encoded}/chapters`, {
        dnts,
        Referer: detailUrl,
        Accept: "application/json, text/javascript, */*; q=0.01",
        "X-Requested-With": "XMLHttpRequest",
      });

      const envelope = JSON.parse(chaptersRaw) as CopyEnvelope<string>;
      if (envelope.code !== undefined && envelope.code !== 200) {
        throw new Error(envelope.message || `MangaCopy chapters error ${envelope.code}`);
      }

      let chapters: Chapter[] = [];
      if (envelope.results && aesKey) {
        const decrypted = decryptCopyMangaPayload(aesKey, envelope.results);
        const parsed = JSON.parse(decrypted) as CopyWebChaptersPayload;
        chapters = parseCopyWebChapters(item.id, pathWord, parsed);
      }

      const result: MediaDetailResult = { item, chapters };
      if (chapters.length > 0) {
        detailCache.set(pathWord, { result, expiresAt: Date.now() + CACHE_TTL_MS });
      }
      return result;
    },

    async getMangaPages(chapterExternalId) {
      const cached = pagesCache.get(chapterExternalId);
      if (cached && cached.expiresAt > Date.now() && cached.pages.length > 0) {
        return cached.pages;
      }

      const slash = chapterExternalId.indexOf("/");
      if (slash <= 0 || slash === chapterExternalId.length - 1) {
        throw new Error(`Invalid MangaCopy chapter identifier: ${chapterExternalId}`);
      }
      const pathWord = chapterExternalId.slice(0, slash);
      const chapterUuid = chapterExternalId.slice(slash + 1);
      const html = await fetchWebText(
        `${SITE_BASE}/comic/${encodeURIComponent(pathWord)}/chapter/${encodeURIComponent(chapterUuid)}`,
        { Referer: `${SITE_BASE}/comic/${encodeURIComponent(pathWord)}` },
      );
      const pages = parseCopyChapterHtml(html);
      if (pages.length > 0) {
        pagesCache.set(chapterExternalId, { pages, expiresAt: Date.now() + CACHE_TTL_MS });
      }
      return pages;
    },

    async getAuthorWorks(authorPathWord, cursor) {
      const offset = cursor ? Number.parseInt(cursor, 10) || 0 : 0;
      const url = `${API_BASE}/comics?free_type=1&limit=${PAGE_LIMIT}&offset=${offset}&author=${encodeURIComponent(authorPathWord)}&ordering=-datetime_updated`;
      return queryComicList(url, offset);
    },

    async getTagWorks(themePathWord, cursor) {
      const offset = cursor ? Number.parseInt(cursor, 10) || 0 : 0;
      const url = `${API_BASE}/comics?free_type=1&limit=${PAGE_LIMIT}&offset=${offset}&theme=${encodeURIComponent(themePathWord)}&ordering=-popular`;
      return queryComicList(url, offset);
    },
  };
}
