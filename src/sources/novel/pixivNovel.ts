import type { Chapter, MediaItem, MediaKind, NamedRef, NovelBlock } from "../../core/types";
import { rewritePixivImageUrl } from "../illustration/pixiv";
import {
  fetchJson,
  nativeHttpTransport,
  type HttpTransport,
  type MediaDetailResult,
  type PageResult,
  type SourceAdapter,
} from "../types";

const SITE_BASE = "https://www.pixiv.net";
const DISCOVER_PAGE_SIZE = 24;

const PIXIV_NOVEL_HEADERS: Record<string, string> = {
  Accept: "application/json",
  "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8",
  "User-Agent":
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  Referer: `${SITE_BASE}/novel/`,
};

interface PixivAjaxEnvelope<T> {
  error?: boolean;
  message?: string;
  body?: T;
}

export interface PixivNovelSummary {
  id?: string | number;
  title?: string;
  url?: string;
  description?: string;
  userId?: string | number;
  userName?: string;
  tags?: string[];
  updateDate?: string;
  createDate?: string;
  xRestrict?: number;
}

interface PixivTopNovelBody {
  thumbnails?: {
    novel?: PixivNovelSummary[];
  };
}

interface PixivSearchNovelBody {
  novel?: {
    data?: PixivNovelSummary[];
    total?: number;
  };
}

export interface PixivNovelEmbeddedImage {
  urls?: {
    medium?: string;
    original?: string;
    "1200x1200"?: string;
    "480mw"?: string;
  };
}

export interface PixivNovelDetailBody {
  id: string;
  title: string;
  description?: string;
  content?: string;
  coverUrl?: string;
  userId: string;
  userName: string;
  uploadDate?: string;
  tags?: {
    tags?: Array<{ tag: string }>;
  };
  seriesNavData?: {
    seriesId: string;
    title?: string;
  } | null;
  textEmbeddedImages?: Record<string, PixivNovelEmbeddedImage> | null;
}

interface PixivSeriesContentBody {
  page?: {
    seriesContents?: Array<{
      id: string;
      title: string;
      order?: number;
    }>;
  };
}

interface PixivUserProfileAll {
  novels?: Record<string, null> | unknown[];
}

interface PixivUserNovelsResponse {
  works?: Record<string, PixivNovelSummary>;
}

function stripHtml(raw?: string): string | undefined {
  if (!raw) return undefined;
  const cleaned = raw
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replaceAll("&amp;", "&")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'")
    .trim();
  return cleaned || undefined;
}

export function parsePixivNovelSummary(item: PixivNovelSummary): MediaItem | null {
  if (!item.id || !item.title) return null;
  const idStr = String(item.id);
  const tags: NamedRef[] = (item.tags ?? []).map((tag) => ({ id: tag, name: tag }));
  const dateRaw = item.updateDate ?? item.createDate;
  return {
    id: `pixiv-novel:${idStr}`,
    sourceId: "pixiv-novel",
    externalId: idStr,
    kind: "novel",
    title: item.title,
    coverUrl: rewritePixivImageUrl(item.url),
    coverReferer: `${SITE_BASE}/`,
    authors: item.userId
      ? [{ id: String(item.userId), name: item.userName || String(item.userId) }]
      : [],
    tags,
    summary: stripHtml(item.description),
    updatedAt: dateRaw ? Date.parse(dateRaw) || Date.now() : Date.now(),
  };
}

/**
 * Parse Pixiv novel markup into `NovelBlock[]`, resolving inline
 * `[uploadedimage:...]` blocks with `i.pixiv.nl` URLs and cleaning ruby/chapter tags.
 */
export function parsePixivNovelContent(
  rawContent: string,
  embeddedImages?: Record<string, PixivNovelEmbeddedImage> | null,
): NovelBlock[] {
  const blocks: NovelBlock[] = [];
  const normalized = rawContent.replaceAll("\r\n", "\n").replaceAll("[newpage]", "\n\n");
  const lines = normalized.split("\n");

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    const uploadMatch = trimmed.match(/^\[uploadedimage:(\d+)\]$/i);
    if (uploadMatch) {
      const img = embeddedImages?.[uploadMatch[1]];
      const rawUrl =
        img?.urls?.medium ?? img?.urls?.["1200x1200"] ?? img?.urls?.original ?? img?.urls?.["480mw"];
      const rewritten = rewritePixivImageUrl(rawUrl);
      if (rewritten) {
        blocks.push({
          type: "image",
          url: rewritten,
          referer: `${SITE_BASE}/`,
        });
      }
      continue;
    }

    const cleaned = trimmed
      .replace(/^\[chapter:([^\]]+)\]$/i, "$1")
      .replace(/\[\[rb:([^>\]]+?)\s*>\s*([^\]]+?)\]\]/gi, "$1")
      .replace(/\[\[jumpuri:([^>\]]+?)\s*>\s*[^\]]+?\]\]/gi, "$1")
      .replace(/\[jump:\d+\]/gi, "")
      .trim();

    if (cleaned.length > 0) {
      blocks.push({ type: "text", text: cleaned });
    }
  }

  return blocks;
}

export function createPixivNovelSource(
  transport: HttpTransport = nativeHttpTransport,
): SourceAdapter {
  let cachedTopNovels: MediaItem[] | null = null;
  let cachedTopExpiresAt = 0;

  async function fetchPixivAjax<T>(url: string): Promise<T> {
    const envelope = await fetchJson<PixivAjaxEnvelope<T>>(transport, url, PIXIV_NOVEL_HEADERS);
    if (envelope.error) {
      throw new Error(envelope.message || `Pixiv Novel API error from ${url}`);
    }
    if (!envelope.body) {
      throw new Error(`Empty response from ${url}`);
    }
    return envelope.body;
  }

  async function searchByMode(
    query: string,
    sMode: "s_tag" | "s_tag_full",
    cursor?: string,
  ): Promise<PageResult<MediaItem>> {
    const page = cursor ? Number.parseInt(cursor, 10) || 1 : 1;
    const encoded = encodeURIComponent(query.trim());
    const url =
      `${SITE_BASE}/ajax/search/novels/${encoded}` +
      `?word=${encoded}&order=date_d&mode=safe&p=${page}&s_mode=${sMode}&lang=zh`;
    const body = await fetchPixivAjax<PixivSearchNovelBody>(url);
    const raw = body.novel?.data ?? [];
    const items = raw
      .map(parsePixivNovelSummary)
      .filter((item): item is MediaItem => item !== null);
    const total = body.novel?.total ?? items.length;
    return {
      items,
      hasNext: raw.length > 0 && page * 30 < total,
      nextCursor: String(page + 1),
    };
  }

  return {
    id: "pixiv-novel",
    name: "Pixiv 小说",
    kinds: ["novel"] as readonly MediaKind[],
    defaultReferer: `${SITE_BASE}/`,

    async discover(_kind, tab, cursor) {
      const offset = cursor ? Number.parseInt(cursor, 10) || 0 : 0;
      if (!cachedTopNovels || Date.now() > cachedTopExpiresAt) {
        const body = await fetchPixivAjax<PixivTopNovelBody>(
          `${SITE_BASE}/ajax/top/novel?mode=all&lang=zh`,
        );
        const list = (body.thumbnails?.novel ?? [])
          .filter((entry) => (entry.xRestrict ?? 0) === 0)
          .map(parsePixivNovelSummary)
          .filter((item): item is MediaItem => item !== null);
        cachedTopNovels = list;
        cachedTopExpiresAt = Date.now() + 5 * 60 * 1000;
      }

      const pool =
        tab === "latest"
          ? [...cachedTopNovels].sort((a, b) => b.updatedAt - a.updatedAt)
          : cachedTopNovels;
      const items = pool.slice(offset, offset + DISCOVER_PAGE_SIZE);
      const nextOffset = offset + items.length;
      return {
        items,
        hasNext: nextOffset < pool.length,
        nextCursor: nextOffset < pool.length ? String(nextOffset) : undefined,
      };
    },

    async search(_kind, query, cursor) {
      return searchByMode(query, "s_tag", cursor);
    },

    async getDetail(externalId): Promise<MediaDetailResult> {
      const encoded = encodeURIComponent(externalId);
      const detail = await fetchPixivAjax<PixivNovelDetailBody>(
        `${SITE_BASE}/ajax/novel/${encoded}?lang=zh`,
      );

      const tags: NamedRef[] = (detail.tags?.tags ?? []).map((entry) => ({
        id: entry.tag,
        name: entry.tag,
      }));
      const item: MediaItem = {
        id: `pixiv-novel:${detail.id}`,
        sourceId: "pixiv-novel",
        externalId: detail.id,
        kind: "novel",
        title: detail.title || `#${detail.id}`,
        coverUrl: rewritePixivImageUrl(detail.coverUrl),
        coverReferer: `${SITE_BASE}/`,
        authors: [{ id: detail.userId, name: detail.userName || detail.userId }],
        tags,
        summary: stripHtml(detail.description),
        updatedAt: detail.uploadDate ? Date.parse(detail.uploadDate) || Date.now() : Date.now(),
      };

      let chapters: Chapter[] = [];
      if (detail.seriesNavData?.seriesId) {
        try {
          const seriesBody = await fetchPixivAjax<PixivSeriesContentBody>(
            `${SITE_BASE}/ajax/novel/series_content/${encodeURIComponent(detail.seriesNavData.seriesId)}?limit=30&last_order=0&order_by=asc&lang=zh`,
          );
          const list = seriesBody.page?.seriesContents ?? [];
          chapters = list.map((ch, idx) => ({
            id: `${item.id}:${ch.id}`,
            mediaId: item.id,
            externalId: String(ch.id),
            index: ch.order ?? idx,
            title: ch.title || `#${idx + 1}`,
          }));
        } catch {
          // Fall back to single chapter if series endpoint fails.
        }
      }

      if (chapters.length === 0) {
        chapters = [
          {
            id: `${item.id}:${detail.id}`,
            mediaId: item.id,
            externalId: detail.id,
            index: 0,
            title: item.title,
          },
        ];
      }

      return { item, chapters };
    },

    async getNovelContent(chapterExternalId) {
      const detail = await fetchPixivAjax<PixivNovelDetailBody>(
        `${SITE_BASE}/ajax/novel/${encodeURIComponent(chapterExternalId)}?lang=zh`,
      );
      return parsePixivNovelContent(detail.content ?? "", detail.textEmbeddedImages);
    },

    async getAuthorWorks(userId, cursor) {
      const offset = cursor ? Number.parseInt(cursor, 10) || 0 : 0;
      const encoded = encodeURIComponent(userId);
      const profile = await fetchPixivAjax<PixivUserProfileAll>(
        `${SITE_BASE}/ajax/user/${encoded}/profile/all?lang=zh`,
      );
      const allIds =
        profile.novels && !Array.isArray(profile.novels)
          ? Object.keys(profile.novels).sort((a, b) => Number(b) - Number(a))
          : [];
      const slice = allIds.slice(offset, offset + DISCOVER_PAGE_SIZE);
      if (slice.length === 0) return { items: [], hasNext: false };

      const idsQuery = slice.map((id) => `ids[]=${encodeURIComponent(id)}`).join("&");
      const worksRes = await fetchPixivAjax<PixivUserNovelsResponse>(
        `${SITE_BASE}/ajax/user/${encoded}/profile/novels?${idsQuery}&lang=zh`,
      );
      const worksMap = worksRes.works ?? {};
      const items = slice
        .map((id) => worksMap[id])
        .filter((w): w is PixivNovelSummary => Boolean(w))
        .map(parsePixivNovelSummary)
        .filter((item): item is MediaItem => item !== null);
      const nextOffset = offset + slice.length;
      return {
        items,
        hasNext: nextOffset < allIds.length,
        nextCursor: nextOffset < allIds.length ? String(nextOffset) : undefined,
      };
    },

    async getTagWorks(tag, cursor) {
      return searchByMode(tag, "s_tag_full", cursor);
    },
  };
}
