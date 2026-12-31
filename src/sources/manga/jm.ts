import { Jm } from "../../core/bridge";
import type { Chapter, ImageAsset, MediaItem, MediaKind, NamedRef } from "../../core/types";
import type { MediaDetailResult, PageResult, SourceAdapter } from "../types";

const PRIMARY_IMAGE_CDN = "https://cdn-msp.jmapiproxy1.cc";
const PAGE_SIZE = 80;

export interface JmApiTransport {
  apiGet(pathAndQuery: string): Promise<string>;
}

const nativeJmTransport: JmApiTransport = {
  apiGet: (pathAndQuery) => Jm.apiGet(pathAndQuery),
};

interface JmSearchItem {
  id?: string | number;
  author?: string;
  name?: string;
  category?: { title?: string } | null;
}

interface JmSearchPage {
  total?: string | number;
  content?: JmSearchItem[];
}

interface JmSeriesEntry {
  id?: string | number;
  name?: string;
  sort?: string | number;
}

interface JmAlbum {
  id?: string | number;
  name?: string;
  author?: string[];
  tags?: string[];
  works?: string[];
  actors?: string[];
  series?: JmSeriesEntry[];
  addtime?: string | number;
  description?: string;
}

interface JmChapter {
  name?: string;
  series_id?: string | number;
  images?: string[];
}

export function normalizeJmId(raw: string): string {
  const cleaned = raw.trim().replace(/^jm/i, "");
  if (!/^\d+$/.test(cleaned)) {
    throw new Error(`Invalid JM ID: ${raw}`);
  }
  return cleaned;
}

export function jmCoverUrl(albumId: string): string {
  return `${PRIMARY_IMAGE_CDN}/media/albums/${albumId}_3x4.jpg`;
}

export function jmPageUrl(photoId: string, filename: string): string {
  return `${PRIMARY_IMAGE_CDN}/media/photos/${photoId}/${filename}`;
}

function isSafeFilename(name: string): boolean {
  return (
    name.length > 0 &&
    name !== "." &&
    name !== ".." &&
    /^[A-Za-z0-9._-]+$/.test(name)
  );
}

function toStringId(val?: string | number): string {
  if (val === undefined || val === null) return "";
  return String(val).trim();
}

function cleanStrings(list?: string[]): string[] {
  return (list ?? [])
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && s.toUpperCase() !== "N/A");
}

function parseSearchItem(raw: JmSearchItem): MediaItem | null {
  const id = toStringId(raw.id);
  if (!id) return null;
  const title = raw.name?.trim() || `JM${id}`;
  const author = raw.author?.trim();
  const category = raw.category?.title?.trim();
  return {
    id: `jm:${id}`,
    sourceId: "jm",
    externalId: id,
    kind: "manga",
    title,
    coverUrl: jmCoverUrl(id),
    authors: author ? [{ id: author, name: author }] : [],
    tags: category ? [{ id: category, name: category }] : [],
    updatedAt: Date.now(),
  };
}

export function createJmSource(transport: JmApiTransport = nativeJmTransport): SourceAdapter {
  async function fetchJson<T>(pathAndQuery: string): Promise<T | null> {
    const raw = await transport.apiGet(pathAndQuery);
    if (!raw || !raw.trim()) return null;
    return JSON.parse(raw) as T;
  }

  async function querySearch(query: string, page: number, order: "mr" | "mv"): Promise<PageResult<MediaItem>> {
    const path =
      `/search?main_tag=0&search_query=${encodeURIComponent(query)}` +
      `&page=${page}&o=${order}&t=a`;
    const data = await fetchJson<JmSearchPage>(path);
    const items = (data?.content ?? [])
      .map(parseSearchItem)
      .filter((item): item is MediaItem => item !== null);
    const total = Number(data?.total ?? items.length) || items.length;
    return {
      items,
      hasNext: items.length > 0 && page * PAGE_SIZE < total,
      nextCursor: String(page + 1),
    };
  }

  return {
    id: "jm",
    name: "JM",
    kinds: ["manga"] as readonly MediaKind[],
    browseTabs: ["popular", "updated"],
    searchOrders: ["latest", "popular"],

    async discover(_kind, tab, cursor) {
      const page = cursor ? Number.parseInt(cursor, 10) || 1 : 1;
      const order = tab === "updated" ? "mr" : "mv";
      const data = await fetchJson<JmSearchPage>(
        `/categories/filter?page=${page}&o=${order}&c=0`,
      );
      const items = (data?.content ?? [])
        .map(parseSearchItem)
        .filter((item): item is MediaItem => item !== null);
      const total = Number(data?.total ?? items.length) || items.length;
      return {
        items,
        hasNext: items.length > 0 && page * PAGE_SIZE < total,
        nextCursor: String(page + 1),
      };
    },

    async search(_kind, query, cursor, order) {
      const trimmed = query.trim();
      const page = cursor ? Number.parseInt(cursor, 10) || 1 : 1;
      // Direct JM ID lookup (e.g. "JM350234" or "350234") on first page
      if (page === 1 && /^(?:jm)?\d{4,}$/i.test(trimmed)) {
        const albumId = normalizeJmId(trimmed);
        const detail = await this.getDetail(albumId).catch(() => null);
        if (detail) {
          return { items: [detail.item], hasNext: false };
        }
      }
      return querySearch(trimmed, page, order === "popular" ? "mv" : "mr");
    },

    async getDetail(externalId): Promise<MediaDetailResult> {
      const id = normalizeJmId(externalId);
      const album = await fetchJson<JmAlbum>(`/album?id=${id}`);
      if (!album || !album.name?.trim()) {
        throw new Error(`JM album ${id} not found`);
      }

      const title = album.name.trim();
      const authors: NamedRef[] = cleanStrings(album.author).map((name) => ({ id: name, name }));
      const tagNames = Array.from(
        new Set([...cleanStrings(album.tags), ...cleanStrings(album.works), ...cleanStrings(album.actors)]),
      );
      const tags: NamedRef[] = tagNames.map((name) => ({ id: name, name }));

      const seriesEntries = (album.series ?? [])
        .map((s) => ({
          id: toStringId(s.id),
          name: s.name?.trim() || "",
          sort: Number(s.sort ?? 0) || 0,
        }))
        .filter((s) => s.id.length > 0)
        .sort((a, b) => a.sort - b.sort);

      const chapters: Chapter[] =
        seriesEntries.length > 0
          ? seriesEntries.map((s, idx) => ({
              id: `jm:${id}:${s.id}`,
              mediaId: `jm:${id}`,
              externalId: s.id,
              index: idx,
              title: s.name || `Ch. ${s.sort || idx + 1}`,
            }))
          : [
              {
                id: `jm:${id}:${id}`,
                mediaId: `jm:${id}`,
                externalId: id,
                index: 0,
                title,
              },
            ];

      const addtimeSec = Number(album.addtime ?? 0) || 0;
      const item: MediaItem = {
        id: `jm:${id}`,
        sourceId: "jm",
        externalId: id,
        kind: "manga",
        title,
        coverUrl: jmCoverUrl(id),
        authors,
        tags,
        summary: album.description?.trim() || undefined,
        updatedAt: addtimeSec > 0 ? addtimeSec * 1000 : Date.now(),
      };

      return { item, chapters };
    },

    async getMangaPages(chapterExternalId): Promise<ImageAsset[]> {
      const photoId = normalizeJmId(chapterExternalId);
      const chapter = await fetchJson<JmChapter>(`/chapter?id=${photoId}`);
      if (!chapter || !chapter.images?.length) {
        throw new Error(`JM chapter ${photoId} has no pages`);
      }
      return chapter.images
        .filter(isSafeFilename)
        .map((file) => ({
          url: jmPageUrl(photoId, file),
        }));
    },

    async getAuthorWorks(author, cursor) {
      const page = cursor ? Number.parseInt(cursor, 10) || 1 : 1;
      return querySearch(author, page, "mr");
    },

    async getTagWorks(tag, cursor) {
      const page = cursor ? Number.parseInt(cursor, 10) || 1 : 1;
      return querySearch(tag, page, "mr");
    },
  };
}
