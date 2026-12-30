import type { ImageAsset, MediaItem, MediaKind, NamedRef } from "../../core/types";
import {
  fetchJson,
  nativeHttpTransport,
  type HttpTransport,
  type MediaDetailResult,
  type PageResult,
  type SourceAdapter,
} from "../types";

const API_BASE = "https://danbooru.donmai.us";
const PAGE_LIMIT = 24;

export interface DanbooruPost {
  id: number;
  tag_string_artist?: string;
  tag_string_character?: string;
  tag_string_general?: string;
  file_url?: string;
  large_file_url?: string;
  preview_file_url?: string;
  image_width?: number;
  image_height?: number;
  created_at?: string;
}

function splitTags(raw?: string): string[] {
  if (!raw) return [];
  return raw
    .split(/\s+/)
    .map((t) => t.trim())
    .filter(Boolean);
}

export function parseDanbooruPost(post: DanbooruPost): MediaItem {
  const artists: NamedRef[] = splitTags(post.tag_string_artist).map((name) => ({
    id: name,
    name: name.replaceAll("_", " "),
  }));
  const characters = splitTags(post.tag_string_character);
  const general = splitTags(post.tag_string_general).slice(0, 12);
  const tags: NamedRef[] = [...characters, ...general].map((name) => ({
    id: name,
    name: name.replaceAll("_", " "),
  }));

  const title =
    characters.length > 0
      ? characters
          .slice(0, 2)
          .map((c) => c.replaceAll("_", " "))
          .join(" · ")
      : artists.length > 0
        ? `${artists[0].name} #${post.id}`
        : `Artwork #${post.id}`;

  return {
    id: `danbooru:${post.id}`,
    sourceId: "danbooru",
    externalId: String(post.id),
    kind: "illustration",
    title,
    coverUrl: post.preview_file_url ?? post.large_file_url ?? post.file_url ?? "",
    coverReferer: `${API_BASE}/`,
    authors: artists,
    tags,
    updatedAt: post.created_at ? Date.parse(post.created_at) || Date.now() : Date.now(),
  };
}

export function parseDanbooruImageAsset(post: DanbooruPost): ImageAsset {
  return {
    url: post.large_file_url ?? post.file_url ?? post.preview_file_url ?? "",
    thumbUrl: post.preview_file_url ?? undefined,
    originalUrl: post.file_url ?? post.large_file_url ?? undefined,
    referer: `${API_BASE}/`,
    width: post.image_width,
    height: post.image_height,
  };
}

export function createDanbooruSource(transport: HttpTransport = nativeHttpTransport): SourceAdapter {
  async function queryPosts(tags: string, cursor?: string): Promise<PageResult<MediaItem>> {
    const page = cursor ? Number.parseInt(cursor, 10) || 1 : 1;
    const url = `${API_BASE}/posts.json?limit=${PAGE_LIMIT}&page=${page}&tags=${encodeURIComponent(tags)}`;
    const posts = await fetchJson<DanbooruPost[]>(transport, url);
    const valid = (posts ?? []).filter((p) => Boolean(p.large_file_url || p.file_url || p.preview_file_url));
    return {
      items: valid.map(parseDanbooruPost),
      hasNext: (posts ?? []).length === PAGE_LIMIT,
      nextCursor: String(page + 1),
    };
  }

  return {
    id: "danbooru",
    name: "Danbooru (Safe)",
    kinds: ["illustration"] as readonly MediaKind[],
    defaultReferer: `${API_BASE}/`,

    async discover(_kind, tab, cursor) {
      const tags = tab === "latest" ? "rating:general" : "rating:general order:rank";
      return queryPosts(tags, cursor);
    },

    async search(_kind, query, cursor) {
      const cleaned = query
        .trim()
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 1)
        .join(" ");
      const tags = cleaned ? `rating:general ${cleaned}` : "rating:general";
      return queryPosts(tags, cursor);
    },

    async getDetail(externalId): Promise<MediaDetailResult> {
      const post = await fetchJson<DanbooruPost>(
        transport,
        `${API_BASE}/posts/${encodeURIComponent(externalId)}.json`,
      );
      return {
        item: parseDanbooruPost(post),
        images: [parseDanbooruImageAsset(post)],
      };
    },

    async getAuthorWorks(authorId, cursor) {
      return queryPosts(`rating:general ${authorId}`, cursor);
    },

    async getTagWorks(tag, cursor) {
      return queryPosts(`rating:general ${tag}`, cursor);
    },
  };
}
