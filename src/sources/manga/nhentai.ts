import type { Chapter, ImageAsset, MediaItem, MediaKind, NamedRef } from "../../core/types";
import {
  DEFAULT_USER_AGENT,
  fetchJson,
  nativeHttpTransport,
  type HttpTransport,
  type MediaDetailResult,
  type PageResult,
  type SearchOrder,
  type SourceAdapter,
} from "../types";

const SITE_BASE = "https://nhentai.net";
const API_BASE = `${SITE_BASE}/api/v2`;
const IMAGE_BASE = "https://i.nhentai.net";
const THUMB_BASE = "https://t.nhentai.net";
const REFERER = `${SITE_BASE}/`;
const FALLBACK_PAGE_SIZE = 25;

const NHENTAI_HEADERS: Record<string, string> = {
  Accept: "application/json",
  "User-Agent": DEFAULT_USER_AGENT,
  "Accept-Language": "en-US,en;q=0.9",
  Referer: REFERER,
};

export interface NhentaiTag {
  id?: number;
  type?: string;
  name?: string;
  slug?: string;
}

interface NhentaiTitle {
  english?: string | null;
  japanese?: string | null;
  pretty?: string | null;
}

interface NhentaiImage {
  path?: string;
  width?: number;
  height?: number;
}

export interface NhentaiSearchItem {
  id?: number;
  media_id?: string;
  english_title?: string | null;
  japanese_title?: string | null;
  thumbnail?: string | null;
  thumbnail_width?: number;
  thumbnail_height?: number;
  num_pages?: number;
  num_favorites?: number;
}

export interface NhentaiSearchResponse {
  result?: NhentaiSearchItem[];
  per_page?: number;
  total?: number;
  num_pages?: number;
}

export interface NhentaiGallery {
  id?: number;
  media_id?: string;
  title?: NhentaiTitle;
  cover?: NhentaiImage;
  thumbnail?: NhentaiImage;
  scanlator?: string | null;
  upload_date?: number;
  tags?: NhentaiTag[];
  num_pages?: number;
  num_favorites?: number;
  pages?: NhentaiImage[];
}

/** Accept a bare gallery number or a nhentai gallery URL. */
export function normalizeNhentaiId(raw: string): string {
  const trimmed = raw.trim();
  const urlMatch = /^https?:\/\/nhentai\.net\/g\/(\d+)(?:[/?#]|$)/i.exec(trimmed);
  const value = urlMatch ? urlMatch[1] : trimmed.replace(/^#/, "");
  if (!/^\d+$/.test(value)) {
    throw new Error(`Invalid nhentai gallery id: ${raw}`);
  }
  return value;
}

/** A bare number or gallery URL opens the gallery directly instead of searching. */
export function parseNhentaiDirectId(raw: string): string | undefined {
  const trimmed = raw.trim();
  if (/^\d+$/.test(trimmed)) return trimmed;
  if (/^https?:\/\/nhentai\.net\/g\/\d+(?:[/?#]|$)/i.test(trimmed)) {
    return normalizeNhentaiId(trimmed);
  }
  return undefined;
}

function nonEmpty(value?: string | null): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

function absoluteImageUrl(base: string, path?: string | null): string {
  const trimmed = path?.trim();
  if (!trimmed) return "";
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `${base}/${trimmed.replace(/^\/+/, "")}`;
}

function positiveInteger(value?: number): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? Math.trunc(value)
    : undefined;
}

function displayTitle(gallery: NhentaiGallery, id: string): string {
  return (
    nonEmpty(gallery.title?.english) ??
    nonEmpty(gallery.title?.pretty) ??
    nonEmpty(gallery.title?.japanese) ??
    `#${id}`
  );
}

function tagRef(tag: NhentaiTag): NamedRef | undefined {
  const slug = nonEmpty(tag.slug) ?? nonEmpty(tag.name);
  if (!slug) return undefined;
  const kind = nonEmpty(tag.type);
  return {
    id: kind ? `${kind}:${slug}` : slug,
    name: nonEmpty(tag.name) ?? slug,
  };
}

function splitTags(tags: NhentaiTag[] | undefined): { authors: NamedRef[]; tags: NamedRef[] } {
  const authors: NamedRef[] = [];
  const refs: NamedRef[] = [];
  const seen = new Set<string>();
  for (const tag of tags ?? []) {
    const ref = tagRef(tag);
    if (!ref) continue;
    if (tag.type === "artist") {
      authors.push(ref);
    } else {
      const key = ref.id ?? ref.name;
      if (seen.has(key)) continue;
      seen.add(key);
      refs.push(ref);
    }
  }
  return { authors, tags: refs };
}

function searchItem(raw: NhentaiSearchItem, now: number): MediaItem | null {
  const id = positiveInteger(raw.id);
  if (id === undefined) return null;
  return {
    id: `nhentai:${id}`,
    sourceId: "nhentai",
    externalId: String(id),
    kind: "manga",
    title: nonEmpty(raw.english_title) ?? nonEmpty(raw.japanese_title) ?? `#${id}`,
    coverUrl: absoluteImageUrl(THUMB_BASE, raw.thumbnail),
    coverReferer: REFERER,
    authors: [],
    tags: [],
    updatedAt: now,
  };
}

export function parseNhentaiSearch(
  response: NhentaiSearchResponse,
  now = Date.now(),
): { items: MediaItem[]; total: number; perPage: number } {
  const items = (response.result ?? [])
    .map((item) => searchItem(item, now))
    .filter((item): item is MediaItem => item !== null);
  const perPage = positiveInteger(response.per_page) ?? FALLBACK_PAGE_SIZE;
  const total = positiveInteger(response.total) ?? items.length;
  return { items, total, perPage };
}

export function parseNhentaiGallery(
  externalId: string,
  gallery: NhentaiGallery,
  now = Date.now(),
): MediaDetailResult {
  const id = normalizeNhentaiId(externalId);
  const title = displayTitle(gallery, id);
  const { authors, tags } = splitTags(gallery.tags);
  const coverPath = gallery.thumbnail?.path ?? gallery.cover?.path;
  const pageCount = positiveInteger(gallery.num_pages);
  const item: MediaItem = {
    id: `nhentai:${id}`,
    sourceId: "nhentai",
    externalId: id,
    kind: "manga",
    title,
    coverUrl: absoluteImageUrl(THUMB_BASE, coverPath),
    coverReferer: REFERER,
    authors,
    tags,
    updatedAt:
      typeof gallery.upload_date === "number" && gallery.upload_date > 0
        ? gallery.upload_date * 1000
        : now,
  };
  const chapter: Chapter = {
    id: `nhentai:${id}:${id}`,
    mediaId: item.id,
    externalId: id,
    index: 0,
    title,
    pageCount,
  };
  return { item, chapters: [chapter] };
}

export function parseNhentaiPages(gallery: NhentaiGallery): ImageAsset[] {
  return (gallery.pages ?? [])
    .filter((page) => nonEmpty(page.path) !== undefined)
    .map((page) => ({
      url: absoluteImageUrl(IMAGE_BASE, page.path),
      referer: REFERER,
      width: positiveInteger(page.width),
      height: positiveInteger(page.height),
    }));
}

const BROWSE_SORTS: Record<string, string> = {
  latest: "date",
  popular: "popular",
  daily: "popular-today",
  weekly: "popular-week",
};

const SEARCH_SORTS: Partial<Record<SearchOrder, string>> = {
  latest: "date",
  popular: "popular",
};

function pageFromCursor(cursor?: string): number {
  const parsed = cursor ? Number.parseInt(cursor, 10) : 1;
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 1;
}

export function createNhentaiSource(transport: HttpTransport = nativeHttpTransport): SourceAdapter {
  async function fetchGallery(externalId: string): Promise<NhentaiGallery> {
    const id = normalizeNhentaiId(externalId);
    return fetchJson<NhentaiGallery>(transport, `${API_BASE}/galleries/${id}`, NHENTAI_HEADERS);
  }

  async function querySearch(
    query: string,
    page: number,
    sort: string | undefined,
  ): Promise<PageResult<MediaItem>> {
    const params = [`query=${encodeURIComponent(query)}`, `page=${page}`];
    if (sort) params.push(`sort=${sort}`);
    const response = await fetchJson<NhentaiSearchResponse>(
      transport,
      `${API_BASE}/search?${params.join("&")}`,
      NHENTAI_HEADERS,
    );
    const { items, total, perPage } = parseNhentaiSearch(response);
    const hasNext = items.length > 0 && page * perPage < total;
    return {
      items,
      hasNext,
      nextCursor: hasNext ? String(page + 1) : undefined,
    };
  }

  return {
    id: "nhentai",
    name: "nhentai",
    kinds: ["manga"] as readonly MediaKind[],
    defaultReferer: REFERER,
    browseTabs: ["latest", "popular", "weekly", "daily"],
    searchOrders: ["latest", "popular"],

    async discover(_kind, tab, cursor) {
      const page = pageFromCursor(cursor);
      return querySearch("*", page, BROWSE_SORTS[tab] ?? BROWSE_SORTS.latest);
    },

    async search(_kind, query, cursor, order) {
      const keyword = query.trim();
      if (!keyword) return { items: [], hasNext: false };
      const page = pageFromCursor(cursor);
      if (page === 1) {
        const directId = parseNhentaiDirectId(keyword);
        if (directId) {
          try {
            const result = parseNhentaiGallery(directId, await fetchGallery(directId));
            return { items: [result.item], hasNext: false };
          } catch {
            // Fall through to a normal keyword search when the direct open fails.
          }
        }
      }
      return querySearch(keyword, page, order ? SEARCH_SORTS[order] : undefined);
    },

    async getDetail(externalId): Promise<MediaDetailResult> {
      const id = normalizeNhentaiId(externalId);
      return parseNhentaiGallery(id, await fetchGallery(id));
    },

    async getMangaPages(chapterExternalId): Promise<ImageAsset[]> {
      const id = normalizeNhentaiId(chapterExternalId);
      const pages = parseNhentaiPages(await fetchGallery(id));
      if (pages.length === 0) {
        throw new Error(`nhentai gallery ${id} has no pages`);
      }
      return pages;
    },
  };
}
