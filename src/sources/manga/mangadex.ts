import type { Chapter, ImageAsset, MediaItem, MediaKind, NamedRef } from "../../core/types";
import {
  fetchJson,
  nativeHttpTransport,
  type HttpTransport,
  type MediaDetailResult,
  type PageResult,
  type SourceAdapter,
} from "../types";

const API_BASE = "https://api.mangadex.org";
const COVER_BASE = "https://uploads.mangadex.org/covers";
const PAGE_LIMIT = 20;

interface MangaDexRelationship {
  id: string;
  type: string;
  attributes?: {
    name?: string;
    fileName?: string;
  };
}

interface MangaDexTag {
  id: string;
  attributes?: {
    name?: Record<string, string>;
  };
}

export interface MangaDexMangaRecord {
  id: string;
  attributes: {
    title?: Record<string, string>;
    description?: Record<string, string>;
    status?: string;
    updatedAt?: string;
    tags?: MangaDexTag[];
  };
  relationships?: MangaDexRelationship[];
}

interface MangaDexListResponse<T> {
  data: T[];
  total?: number;
  offset?: number;
  limit?: number;
}

interface MangaDexChapterRecord {
  id: string;
  attributes: {
    volume?: string | null;
    chapter?: string | null;
    title?: string | null;
    pages?: number;
    publishAt?: string;
  };
}

interface MangaDexAtHomeResponse {
  baseUrl: string;
  chapter: {
    hash: string;
    data: string[];
    dataSaver: string[];
  };
}

function pickLocalizedText(map?: Record<string, string>): string {
  if (!map) return "";
  return (
    map["zh"] ??
    map["zh-hk"] ??
    map["zh-ro"] ??
    map["en"] ??
    map["ja-ro"] ??
    map["ja"] ??
    Object.values(map)[0] ??
    ""
  );
}

export function parseMangaDexItem(record: MangaDexMangaRecord): MediaItem {
  const rels = record.relationships ?? [];
  const coverRel = rels.find((r) => r.type === "cover_art");
  const coverFile = coverRel?.attributes?.fileName;
  const coverUrl = coverFile ? `${COVER_BASE}/${record.id}/${coverFile}.256.jpg` : "";

  const authors: NamedRef[] = rels
    .filter((r) => r.type === "author" || r.type === "artist")
    .map((r) => ({ id: r.id, name: r.attributes?.name ?? r.id }))
    .filter((a, idx, arr) => arr.findIndex((x) => x.name === a.name) === idx);

  const tags: NamedRef[] = (record.attributes.tags ?? [])
    .map((tag) => ({
      id: tag.id,
      name: pickLocalizedText(tag.attributes?.name),
    }))
    .filter((t) => t.name.length > 0);

  const rawStatus = record.attributes.status;
  const status =
    rawStatus === "ongoing"
      ? "ongoing"
      : rawStatus === "completed"
        ? "completed"
        : "unknown";

  return {
    id: `mangadex:${record.id}`,
    sourceId: "mangadex",
    externalId: record.id,
    kind: "manga",
    title: pickLocalizedText(record.attributes.title) || record.id,
    coverUrl,
    authors,
    tags,
    summary: pickLocalizedText(record.attributes.description) || undefined,
    status,
    updatedAt: record.attributes.updatedAt ? Date.parse(record.attributes.updatedAt) || Date.now() : Date.now(),
  };
}

export function parseMangaDexChapters(
  mediaId: string,
  records: MangaDexChapterRecord[],
): Chapter[] {
  return records.map((rec, idx) => {
    const chNum = rec.attributes.chapter ? `Ch. ${rec.attributes.chapter}` : `#${idx + 1}`;
    const suffix = rec.attributes.title ? ` — ${rec.attributes.title}` : "";
    return {
      id: `${mediaId}:${rec.id}`,
      mediaId,
      externalId: rec.id,
      index: idx,
      title: `${chNum}${suffix}`,
      volume: rec.attributes.volume ?? undefined,
      pageCount: rec.attributes.pages ?? undefined,
      publishedAt: rec.attributes.publishAt ? Date.parse(rec.attributes.publishAt) || undefined : undefined,
    };
  });
}

export function parseMangaDexPages(payload: MangaDexAtHomeResponse): ImageAsset[] {
  const { baseUrl, chapter } = payload;
  const useSaver = chapter.dataSaver.length > 0;
  const list = useSaver ? chapter.dataSaver : chapter.data;
  return list.map((fileName, idx) => ({
    url: `${baseUrl}/${useSaver ? "data-saver" : "data"}/${chapter.hash}/${fileName}`,
    originalUrl: chapter.data[idx]
      ? `${baseUrl}/data/${chapter.hash}/${chapter.data[idx]}`
      : undefined,
  }));
}

export function createMangaDexSource(transport: HttpTransport = nativeHttpTransport): SourceAdapter {
  return {
    id: "mangadex",
    name: "MangaDex",
    kinds: ["manga"] as readonly MediaKind[],

    async discover(_kind, tab, cursor) {
      const offset = cursor ? Number.parseInt(cursor, 10) || 0 : 0;
      const orderParam =
        tab === "latest" ? "order[latestUploadedChapter]=desc" : "order[followedCount]=desc";
      const url =
        `${API_BASE}/manga?limit=${PAGE_LIMIT}&offset=${offset}` +
        `&includes[]=cover_art&includes[]=author` +
        `&contentRating[]=safe&contentRating[]=suggestive&${orderParam}`;
      const json = await fetchJson<MangaDexListResponse<MangaDexMangaRecord>>(transport, url);
      const items = (json.data ?? []).map(parseMangaDexItem);
      const nextOffset = offset + items.length;
      const total = json.total ?? nextOffset;
      return {
        items,
        hasNext: items.length === PAGE_LIMIT && nextOffset < total,
        nextCursor: String(nextOffset),
      };
    },

    async search(_kind, query, cursor) {
      const offset = cursor ? Number.parseInt(cursor, 10) || 0 : 0;
      const encoded = encodeURIComponent(query.trim());
      const url =
        `${API_BASE}/manga?title=${encoded}&limit=${PAGE_LIMIT}&offset=${offset}` +
        `&includes[]=cover_art&includes[]=author` +
        `&contentRating[]=safe&contentRating[]=suggestive`;
      const json = await fetchJson<MangaDexListResponse<MangaDexMangaRecord>>(transport, url);
      const items = (json.data ?? []).map(parseMangaDexItem);
      const nextOffset = offset + items.length;
      const total = json.total ?? nextOffset;
      return {
        items,
        hasNext: items.length === PAGE_LIMIT && nextOffset < total,
        nextCursor: String(nextOffset),
      };
    },

    async getDetail(externalId): Promise<MediaDetailResult> {
      const [detailJson, feedJson] = await Promise.all([
        fetchJson<{ data: MangaDexMangaRecord }>(
          transport,
          `${API_BASE}/manga/${encodeURIComponent(externalId)}?includes[]=cover_art&includes[]=author&includes[]=artist`,
        ),
        fetchJson<MangaDexListResponse<MangaDexChapterRecord>>(
          transport,
          `${API_BASE}/manga/${encodeURIComponent(externalId)}/feed?limit=100&order[chapter]=asc&translatedLanguage[]=zh&translatedLanguage[]=zh-hk&translatedLanguage[]=en`,
        ),
      ]);
      const item = parseMangaDexItem(detailJson.data);
      const chapters = parseMangaDexChapters(item.id, feedJson.data ?? []);
      return { item, chapters };
    },

    async getMangaPages(chapterExternalId) {
      const payload = await fetchJson<MangaDexAtHomeResponse>(
        transport,
        `${API_BASE}/at-home/server/${encodeURIComponent(chapterExternalId)}`,
      );
      return parseMangaDexPages(payload);
    },

    async getTagWorks(tagId, cursor) {
      const offset = cursor ? Number.parseInt(cursor, 10) || 0 : 0;
      const url =
        `${API_BASE}/manga?includedTags[]=${encodeURIComponent(tagId)}&limit=${PAGE_LIMIT}&offset=${offset}` +
        `&includes[]=cover_art&includes[]=author&contentRating[]=safe&contentRating[]=suggestive`;
      const json = await fetchJson<MangaDexListResponse<MangaDexMangaRecord>>(transport, url);
      const items = (json.data ?? []).map(parseMangaDexItem);
      const nextOffset = offset + items.length;
      return {
        items,
        hasNext: items.length === PAGE_LIMIT,
        nextCursor: String(nextOffset),
      };
    },
  };
}
