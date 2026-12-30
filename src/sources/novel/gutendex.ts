import type { Chapter, MediaItem, MediaKind, NamedRef, NovelBlock } from "../../core/types";
import {
  fetchJson,
  nativeHttpTransport,
  type HttpTransport,
  type MediaDetailResult,
  type PageResult,
  type SourceAdapter,
} from "../types";

const API_BASE = "https://gutendex.com";

export interface GutendexPerson {
  name: string;
}

export interface GutendexBook {
  id: number;
  title: string;
  authors?: GutendexPerson[];
  subjects?: string[];
  bookshelves?: string[];
  formats?: Record<string, string>;
}

interface GutendexListResponse {
  count: number;
  next: string | null;
  results: GutendexBook[];
}

export function pickGutendexTextUrl(formats?: Record<string, string>): string | null {
  if (!formats) return null;
  const preferredKeys = [
    "text/plain; charset=utf-8",
    "text/plain; charset=us-ascii",
    "text/plain",
  ];
  for (const key of preferredKeys) {
    if (formats[key] && !formats[key].endsWith(".zip")) {
      return formats[key];
    }
  }
  const fallback = Object.entries(formats).find(
    ([mime, url]) => mime.startsWith("text/plain") && !url.endsWith(".zip"),
  );
  return fallback ? fallback[1] : null;
}

export function parseGutendexBook(book: GutendexBook): MediaItem {
  const coverUrl = book.formats?.["image/jpeg"] ?? "";
  const authors: NamedRef[] = (book.authors ?? []).map((a) => ({
    id: a.name,
    name: a.name,
  }));
  const tags: NamedRef[] = [...(book.bookshelves ?? []), ...(book.subjects ?? [])]
    .slice(0, 8)
    .map((name) => ({ id: name, name }));

  return {
    id: `gutendex:${book.id}`,
    sourceId: "gutendex",
    externalId: String(book.id),
    kind: "novel",
    title: book.title,
    coverUrl,
    authors,
    tags,
    status: "completed",
    updatedAt: Date.now(),
  };
}

export function parsePlainTextToBlocks(rawText: string, maxParagraphs = 400): NovelBlock[] {
  const normalized = rawText.replaceAll("\r\n", "\n");
  const paragraphs = normalized
    .split(/\n{2,}/)
    .map((chunk) => chunk.replace(/\s+/g, " ").trim())
    .filter((chunk) => chunk.length > 0);

  return paragraphs.slice(0, maxParagraphs).map((text) => ({
    type: "text" as const,
    text,
  }));
}

export function createGutendexSource(transport: HttpTransport = nativeHttpTransport): SourceAdapter {
  return {
    id: "gutendex",
    name: "Gutendex",
    kinds: ["novel"] as readonly MediaKind[],

    async discover(_kind, tab, cursor) {
      const page = cursor ? Number.parseInt(cursor, 10) || 1 : 1;
      const sort = tab === "latest" ? "descending" : "popular";
      const url = `${API_BASE}/books?sort=${sort}&page=${page}`;
      const json = await fetchJson<GutendexListResponse>(transport, url);
      return {
        items: (json.results ?? []).map(parseGutendexBook),
        hasNext: Boolean(json.next),
        nextCursor: String(page + 1),
      };
    },

    async search(_kind, query, cursor) {
      const page = cursor ? Number.parseInt(cursor, 10) || 1 : 1;
      const url = `${API_BASE}/books?search=${encodeURIComponent(query.trim())}&page=${page}`;
      const json = await fetchJson<GutendexListResponse>(transport, url);
      return {
        items: (json.results ?? []).map(parseGutendexBook),
        hasNext: Boolean(json.next),
        nextCursor: String(page + 1),
      };
    },

    async getDetail(externalId): Promise<MediaDetailResult> {
      const book = await fetchJson<GutendexBook>(
        transport,
        `${API_BASE}/books/${encodeURIComponent(externalId)}`,
      );
      const item = parseGutendexBook(book);
      const textUrl = pickGutendexTextUrl(book.formats);
      const chapters: Chapter[] = textUrl
        ? [
            {
              id: `${item.id}:full`,
              mediaId: item.id,
              externalId: textUrl,
              index: 0,
              title: item.title,
            },
          ]
        : [];
      return { item, chapters };
    },

    async getNovelContent(chapterExternalId) {
      const response = await transport.fetch({
        url: chapterExternalId,
        method: "GET",
        headers: { "User-Agent": "zaobi/1.0" },
        timeoutMs: 20_000,
      });
      if (response.status < 200 || response.status >= 300) {
        throw new Error(`HTTP ${response.status} from ${chapterExternalId}`);
      }
      return parsePlainTextToBlocks(response.bodyText);
    },

    async getTagWorks(tag, cursor) {
      const page = cursor ? Number.parseInt(cursor, 10) || 1 : 1;
      const url = `${API_BASE}/books?topic=${encodeURIComponent(tag)}&page=${page}`;
      const json = await fetchJson<GutendexListResponse>(transport, url);
      return {
        items: (json.results ?? []).map(parseGutendexBook),
        hasNext: Boolean(json.next),
        nextCursor: String(page + 1),
      };
    },
  };
}
