import type { ImageAsset, MediaItem, MediaKind, NamedRef } from "../../core/types";
import { pixivSearchSite } from "../../core/pixivSettings";
import { rewritePixivImageUrl } from "../pixivImage";
import { searchHibiPixiv } from "../pixivSearch";
import {
  fetchJson,
  nativeHttpTransport,
  type HttpTransport,
  type MediaDetailResult,
  type PageResult,
  type SearchOrder,
  type SourceAdapter,
} from "../types";

const SITE_BASE = "https://www.pixiv.net";
const AUTHOR_PAGE_SIZE = 24;

const PIXIV_HEADERS: Record<string, string> = {
  Accept: "application/json",
  "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8",
  "User-Agent":
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  Referer: `${SITE_BASE}/`,
};

export interface PixivRankingItem {
  illust_id: number;
  title: string;
  url: string;
  user_id: number;
  user_name: string;
  tags?: string[];
  illust_page_count?: string;
  date?: string;
}

interface PixivRankingResponse {
  contents?: PixivRankingItem[];
  next?: number | false;
}

interface PixivAjaxEnvelope<T> {
  error?: boolean;
  message?: string;
  body?: T;
}

export interface PixivSearchIllustItem {
  id?: string | number;
  title?: string;
  url?: string;
  userId?: string | number;
  userName?: string;
  tags?: string[];
  updateDate?: string;
}

interface PixivSearchResponse {
  illust?: {
    data?: PixivSearchIllustItem[];
    total?: number;
  };
}

export interface PixivIllustDetailBody {
  illustId: string;
  illustTitle: string;
  illustComment?: string;
  userId: string;
  userName: string;
  uploadDate?: string;
  urls?: {
    thumb?: string;
    small?: string;
    regular?: string;
    original?: string;
  };
  tags?: {
    tags?: Array<{
      tag: string;
      translation?: { en?: string };
    }>;
  };
}

export interface PixivIllustPageItem {
  urls: {
    thumb_mini?: string;
    small?: string;
    regular?: string;
    original?: string;
  };
  width?: number;
  height?: number;
}

interface PixivUserProfileAll {
  illusts?: Record<string, null> | unknown[];
}

interface PixivUserWorksResponse {
  works?: Record<string, PixivSearchIllustItem>;
}

export { rewritePixivImageUrl };

function stripHtmlTags(raw?: string): string | undefined {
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

export function parsePixivRankingItem(item: PixivRankingItem): MediaItem {
  const tags: NamedRef[] = (item.tags ?? []).map((tag) => ({ id: tag, name: tag }));
  return {
    id: `pixiv:${item.illust_id}`,
    sourceId: "pixiv",
    externalId: String(item.illust_id),
    kind: "illustration",
    title: item.title || `#${item.illust_id}`,
    coverUrl: rewritePixivImageUrl(item.url),
    coverReferer: `${SITE_BASE}/`,
    authors: [{ id: String(item.user_id), name: item.user_name || String(item.user_id) }],
    tags,
    updatedAt: item.date ? Date.parse(item.date) || Date.now() : Date.now(),
  };
}

export function parsePixivSearchItem(item: PixivSearchIllustItem): MediaItem | null {
  if (!item.id || !item.title) return null;
  const idStr = String(item.id);
  const tags: NamedRef[] = (item.tags ?? []).map((tag) => ({ id: tag, name: tag }));
  return {
    id: `pixiv:${idStr}`,
    sourceId: "pixiv",
    externalId: idStr,
    kind: "illustration",
    title: item.title,
    coverUrl: rewritePixivImageUrl(item.url),
    coverReferer: `${SITE_BASE}/`,
    authors: item.userId
      ? [{ id: String(item.userId), name: item.userName || String(item.userId) }]
      : [],
    tags,
    updatedAt: item.updateDate ? Date.parse(item.updateDate) || Date.now() : Date.now(),
  };
}

export function parsePixivDetail(
  detail: PixivIllustDetailBody,
  pages: PixivIllustPageItem[],
): MediaDetailResult {
  const tags: NamedRef[] = (detail.tags?.tags ?? []).map((entry) => ({
    id: entry.tag,
    name: entry.tag,
  }));

  const item: MediaItem = {
    id: `pixiv:${detail.illustId}`,
    sourceId: "pixiv",
    externalId: detail.illustId,
    kind: "illustration",
    title: detail.illustTitle || `#${detail.illustId}`,
    coverUrl: rewritePixivImageUrl(
      detail.urls?.small ?? detail.urls?.regular ?? detail.urls?.thumb ?? detail.urls?.original,
    ),
    coverReferer: `${SITE_BASE}/`,
    authors: [{ id: detail.userId, name: detail.userName || detail.userId }],
    tags,
    summary: stripHtmlTags(detail.illustComment),
    updatedAt: detail.uploadDate ? Date.parse(detail.uploadDate) || Date.now() : Date.now(),
  };

  const images: ImageAsset[] =
    pages.length > 0
      ? pages.map((page) => ({
          url: rewritePixivImageUrl(page.urls.regular ?? page.urls.original ?? page.urls.small),
          thumbUrl: rewritePixivImageUrl(page.urls.small ?? page.urls.thumb_mini ?? page.urls.regular) || undefined,
          originalUrl: rewritePixivImageUrl(page.urls.original ?? page.urls.regular) || undefined,
          referer: `${SITE_BASE}/`,
          width: page.width,
          height: page.height,
        }))
      : detail.urls?.regular || detail.urls?.original
        ? [
            {
              url: rewritePixivImageUrl(detail.urls.regular ?? detail.urls.original),
              thumbUrl: rewritePixivImageUrl(detail.urls.small ?? detail.urls.thumb) || undefined,
              originalUrl: rewritePixivImageUrl(detail.urls.original ?? detail.urls.regular) || undefined,
              referer: `${SITE_BASE}/`,
            },
          ]
        : [];

  return { item, images };
}

export function createPixivSource(transport: HttpTransport = nativeHttpTransport): SourceAdapter {
  async function fetchPixivAjax<T>(url: string): Promise<T> {
    const envelope = await fetchJson<PixivAjaxEnvelope<T>>(transport, url, PIXIV_HEADERS);
    if (envelope.error) {
      throw new Error(envelope.message || `Pixiv API error from ${url}`);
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
    order: SearchOrder = "latest",
  ): Promise<PageResult<MediaItem>> {
    const page = cursor ? Number.parseInt(cursor, 10) || 1 : 1;
    if (pixivSearchSite() === "hibiapi.getloli.com") {
      return searchHibiPixiv(transport, "illustration", query, sMode, page, parsePixivSearchItem, order);
    }
    const encoded = encodeURIComponent(query.trim());
    const url =
      `${SITE_BASE}/ajax/search/illustrations/${encoded}` +
      `?word=${encoded}&order=${order === "oldest" ? "date" : "date_d"}&mode=all&p=${page}&s_mode=${sMode}&type=illust&lang=zh`;
    const body = await fetchPixivAjax<PixivSearchResponse>(url);
    const raw = body.illust?.data ?? [];
    const items = raw
      .map(parsePixivSearchItem)
      .filter((item): item is MediaItem => item !== null);
    const total = body.illust?.total ?? items.length;
    return {
      items,
      hasNext: raw.length > 0 && page * 60 < total,
      nextCursor: String(page + 1),
    };
  }

  return {
    id: "pixiv",
    name: "Pixiv",
    kinds: ["illustration"] as readonly MediaKind[],
    defaultReferer: `${SITE_BASE}/`,
    browseTabs: ["daily", "rookie"],
    searchOrders: ["latest", "oldest"],

    async discover(_kind, tab, cursor) {
      const page = cursor ? Number.parseInt(cursor, 10) || 1 : 1;
      const mode = tab === "rookie" ? "rookie" : "daily";
      const url = `${SITE_BASE}/ranking.php?mode=${mode}&content=illust&p=${page}&format=json`;
      const json = await fetchJson<PixivRankingResponse>(transport, url, PIXIV_HEADERS);
      const items = (json.contents ?? [])
        .filter(
          (entry) =>
            Boolean(entry.illust_id) &&
            Boolean(entry.title) &&
            Boolean(entry.url) &&
            !entry.url.includes("limit_unviewable"),
        )
        .map(parsePixivRankingItem);
      return {
        items,
        hasNext: typeof json.next === "number" && json.next > page,
        nextCursor: typeof json.next === "number" ? String(json.next) : undefined,
      };
    },

    async search(_kind, query, cursor, order) {
      return searchByMode(query, "s_tag", cursor, order);
    },

    async getDetail(externalId): Promise<MediaDetailResult> {
      const encoded = encodeURIComponent(externalId);
      const [detail, pages] = await Promise.all([
        fetchPixivAjax<PixivIllustDetailBody>(`${SITE_BASE}/ajax/illust/${encoded}?lang=zh`),
        fetchPixivAjax<PixivIllustPageItem[]>(`${SITE_BASE}/ajax/illust/${encoded}/pages?lang=zh`),
      ]);
      return parsePixivDetail(detail, pages ?? []);
    },

    async getAuthorWorks(userId, cursor) {
      const offset = cursor ? Number.parseInt(cursor, 10) || 0 : 0;
      const encoded = encodeURIComponent(userId);
      const profile = await fetchPixivAjax<PixivUserProfileAll>(
        `${SITE_BASE}/ajax/user/${encoded}/profile/all?lang=zh`,
      );
      const allIds =
        profile.illusts && !Array.isArray(profile.illusts)
          ? Object.keys(profile.illusts).sort((a, b) => Number(b) - Number(a))
          : [];
      const slice = allIds.slice(offset, offset + AUTHOR_PAGE_SIZE);
      if (slice.length === 0) {
        return { items: [], hasNext: false };
      }

      const idsQuery = slice.map((id) => `ids[]=${encodeURIComponent(id)}`).join("&");
      const worksRes = await fetchPixivAjax<PixivUserWorksResponse>(
        `${SITE_BASE}/ajax/user/${encoded}/profile/illusts?${idsQuery}&work_category=illustManga&is_first_page=1&lang=zh`,
      );
      const worksMap = worksRes.works ?? {};
      const items = slice
        .map((id) => worksMap[id])
        .filter((w): w is PixivSearchIllustItem => Boolean(w))
        .map(parsePixivSearchItem)
        .filter((item): item is MediaItem => item !== null);
      const nextOffset = offset + slice.length;
      return {
        items,
        hasNext: nextOffset < allIds.length,
        nextCursor: String(nextOffset),
      };
    },

    async getTagWorks(tag, cursor) {
      return searchByMode(tag, "s_tag_full", cursor);
    },
  };
}
