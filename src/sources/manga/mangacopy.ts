import type { Chapter, ImageAsset, MediaItem, MediaKind, NamedRef } from "../../core/types";
import {
  fetchJson,
  nativeHttpTransport,
  type HttpTransport,
  type MediaDetailResult,
  type PageResult,
  type SourceAdapter,
} from "../types";

const SITE_BASE = "https://www.mangacopy.com";
const API_BASE = "https://api.mangacopy.com/api/v3";
const PAGE_LIMIT = 24;

const COPY_HEADERS: Record<string, string> = {
  Accept: "application/json",
  "User-Agent": "COPY/2.2.5",
  source: "copyApp",
  platform: "3",
  version: "2.2.5",
  region: "1",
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

interface CopyDetailResults {
  comic: CopyComicRecord;
}

export interface CopyChapterRecord {
  uuid: string;
  comic_path_word?: string;
  name: string;
  index?: number;
  size?: number;
  datetime_created?: string;
}

export interface CopyChapterContentResults {
  chapter: {
    uuid?: string;
    name?: string;
    contents?: Array<{ url: string }>;
    words?: number[];
  };
}

function parseStatus(status?: { value?: number }): MediaItem["status"] {
  if (status?.value === 0) return "ongoing";
  if (status?.value === 1) return "completed";
  return "unknown";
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

export function parseCopyChapters(
  mediaId: string,
  comicPathWord: string,
  records: CopyChapterRecord[],
): Chapter[] {
  return records.map((rec, idx) => ({
    id: `${mediaId}:${rec.uuid}`,
    mediaId,
    externalId: `${comicPathWord}/${rec.uuid}`,
    index: rec.index ?? idx,
    title: rec.name || `#${idx + 1}`,
    pageCount: rec.size ?? undefined,
    publishedAt: rec.datetime_created ? Date.parse(rec.datetime_created) || undefined : undefined,
  }));
}

/**
 * Reorder CopyManga chapter images using the `words` index mapping.
 * `words[i]` specifies the true reading position of `contents[i]`.
 */
export function parseCopyChapterPages(payload: CopyChapterContentResults): ImageAsset[] {
  const contents = payload.chapter?.contents ?? [];
  const words = payload.chapter?.words ?? [];

  let orderedUrls: string[];
  if (words.length === contents.length && contents.length > 0) {
    const slots = new Array<string | undefined>(contents.length);
    let valid = true;
    for (let i = 0; i < contents.length; i++) {
      const targetIndex = words[i];
      if (
        typeof targetIndex !== "number" ||
        targetIndex < 0 ||
        targetIndex >= contents.length ||
        slots[targetIndex] !== undefined
      ) {
        valid = false;
        break;
      }
      slots[targetIndex] = contents[i].url;
    }
    orderedUrls = valid
      ? slots.filter((u): u is string => Boolean(u))
      : contents.map((item) => item.url);
  } else {
    orderedUrls = contents.map((item) => item.url);
  }

  return orderedUrls.map((url) => ({
    url,
    originalUrl: url.replace(/\.c\d+x\./, ".c1500x."),
    referer: `${SITE_BASE}/`,
  }));
}

export function createMangaCopySource(transport: HttpTransport = nativeHttpTransport): SourceAdapter {
  async function fetchCopyJson<T>(url: string): Promise<T> {
    const envelope = await fetchJson<CopyEnvelope<T>>(transport, url, COPY_HEADERS);
    if (envelope.code !== undefined && envelope.code !== 200) {
      throw new Error(envelope.message || `MangaCopy API error ${envelope.code}`);
    }
    if (!envelope.results) {
      throw new Error(`Empty response from ${url}`);
    }
    return envelope.results;
  }

  async function queryComicList(url: string, offset: number): Promise<PageResult<MediaItem>> {
    const results = await fetchCopyJson<CopyListResults<CopyComicRecord>>(url);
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

    async discover(_kind, tab, cursor) {
      const offset = cursor ? Number.parseInt(cursor, 10) || 0 : 0;
      const ordering = tab === "latest" ? "-datetime_updated" : "-popular";
      const url = `${API_BASE}/comics?free_type=1&limit=${PAGE_LIMIT}&offset=${offset}&ordering=${ordering}&_update=true`;
      return queryComicList(url, offset);
    },

    async search(_kind, query, cursor) {
      const offset = cursor ? Number.parseInt(cursor, 10) || 0 : 0;
      const url = `${API_BASE}/search/comic?format=json&limit=${PAGE_LIMIT}&offset=${offset}&platform=3&q=${encodeURIComponent(query.trim())}`;
      return queryComicList(url, offset);
    },

    async getDetail(pathWord): Promise<MediaDetailResult> {
      const encoded = encodeURIComponent(pathWord);
      const [detailRes, chaptersRes] = await Promise.all([
        fetchCopyJson<CopyDetailResults>(`${API_BASE}/comic2/${encoded}?platform=3`),
        fetchCopyJson<CopyListResults<CopyChapterRecord>>(
          `${API_BASE}/comic/${encoded}/group/default/chapters?limit=500&offset=0&platform=3`,
        ),
      ]);
      const item = parseCopyComic(detailRes.comic);
      const chapters = parseCopyChapters(item.id, pathWord, chaptersRes.list ?? []);
      return { item, chapters };
    },

    async getMangaPages(chapterExternalId) {
      const slash = chapterExternalId.indexOf("/");
      if (slash <= 0 || slash === chapterExternalId.length - 1) {
        throw new Error(`Invalid MangaCopy chapter identifier: ${chapterExternalId}`);
      }
      const pathWord = chapterExternalId.slice(0, slash);
      const chapterUuid = chapterExternalId.slice(slash + 1);
      const results = await fetchCopyJson<CopyChapterContentResults>(
        `${API_BASE}/comic/${encodeURIComponent(pathWord)}/chapter2/${encodeURIComponent(chapterUuid)}?platform=3`,
      );
      return parseCopyChapterPages(results);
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
