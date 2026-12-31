import type { Chapter, ImageAsset, MediaItem, MediaKind, NamedRef } from "../../core/types";
import {
  DEFAULT_USER_AGENT,
  httpStatusError,
  nativeHttpTransport,
  type HttpTransport,
  type MediaDetailResult,
  type PageResult,
  type SourceAdapter,
} from "../types";

const SITE_BASE = "https://e-hentai.org";
const API_URL = "https://api.e-hentai.org/api.php";
const REFERER = `${SITE_BASE}/`;
const GALLERY_PAGE_SIZE = 20;

const HTML_HEADERS: Record<string, string> = {
  "User-Agent": DEFAULT_USER_AGENT,
  Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  "Accept-Language": "en-US,en;q=0.9",
  Referer: REFERER,
};

const GDATA_HEADERS: Record<string, string> = {
  "User-Agent": DEFAULT_USER_AGENT,
  Accept: "application/json",
  "Accept-Language": "en-US,en;q=0.9",
  "Content-Type": "application/json",
  Origin: SITE_BASE,
  Referer: REFERER,
};

export interface EhentaiTag {
  namespace: string;
  name: string;
}

interface GdataItem {
  gid?: number;
  token?: string;
  title?: string;
  title_jpn?: string;
  category?: string;
  thumb?: string;
  uploader?: string;
  posted?: string | number;
  filecount?: string | number;
  filesize?: number;
  rating?: string | number;
  torrentcount?: string | number;
  tags?: string[];
  expunged?: boolean;
}

interface GdataResponse {
  gmetadata?: GdataItem[];
  error?: string;
}

export interface EhentaiSearchParseResult {
  items: MediaItem[];
  nextCursor?: string;
}

export interface EhentaiGalleryPageLink {
  number: number;
  url: string;
}

export function decodeHtmlEntities(raw: string): string {
  return raw
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&#039;", "'")
    .replaceAll("&#39;", "'")
    .replaceAll("&apos;", "'")
    .replaceAll("&nbsp;", " ")
    .replaceAll("&hellip;", "…")
    .replaceAll("&amp;", "&");
}

function collapseWhitespace(raw: string): string {
  return raw.replace(/\s+/g, " ").trim();
}

function attrValue(tag: string, name: string): string | undefined {
  const match = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i").exec(tag);
  if (!match) return undefined;
  return decodeHtmlEntities(match[1] ?? match[2] ?? match[3] ?? "");
}

function absoluteUrl(raw: string): string {
  const trimmed = raw.trim();
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (trimmed.startsWith("//")) return `https:${trimmed}`;
  return `${SITE_BASE}${trimmed.startsWith("/") ? "" : "/"}${trimmed}`;
}

function hasClass(tag: string, name: string): boolean {
  return (attrValue(tag, "class") ?? "").split(/\s+/).includes(name);
}

function positiveInteger(value: unknown): number | undefined {
  const parsed = typeof value === "number" ? value : Number.parseInt(String(value ?? ""), 10);
  return Number.isFinite(parsed) && parsed > 0 ? Math.trunc(parsed) : undefined;
}

/**
 * Normalize `gid-token`, `gid/token`, or a `/g/gid/token/` gallery URL.
 * Tokens are lowercase hexadecimal and part of the persisted gallery id.
 */
export function parseEhentaiWorkId(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) throw new Error("Invalid E-Hentai gallery id: empty");
  let gid = "";
  let token = "";
  if (/^https?:\/\//i.test(trimmed)) {
    const match = /^https?:\/\/[^/]+\/g\/(\d+)\/([0-9a-fA-F]{10})(?:[/?#]|$)/i.exec(trimmed);
    if (!match) throw new Error(`Invalid E-Hentai gallery URL: ${raw}`);
    gid = match[1];
    token = match[2];
  } else {
    const match = /^(\d+)[/-]([0-9a-fA-F]{10})$/.exec(trimmed);
    if (!match) throw new Error(`Invalid E-Hentai gallery id: ${raw}`);
    gid = match[1];
    token = match[2];
  }
  return `${gid}-${token.toLowerCase()}`;
}

/** A gallery URL or `gid-token` opens the gallery directly instead of searching. */
export function parseEhentaiDirectId(raw: string): string | undefined {
  const trimmed = raw.trim();
  if (/^https?:\/\/[^/]+\/g\/\d+\/[0-9a-fA-F]{10}/i.test(trimmed)) {
    return parseEhentaiWorkId(trimmed);
  }
  if (/^\d+[/-][0-9a-fA-F]{10}$/.test(trimmed)) {
    return parseEhentaiWorkId(trimmed);
  }
  return undefined;
}

export function parseEhentaiTag(raw: string): EhentaiTag | undefined {
  const index = raw.indexOf(":");
  if (index <= 0) return undefined;
  const namespace = raw.slice(0, index).trim().toLowerCase();
  const name = collapseWhitespace(raw.slice(index + 1));
  if (!namespace || !name) return undefined;
  return { namespace, name };
}

function splitTags(rawTags: string[] | undefined): { authors: NamedRef[]; tags: NamedRef[] } {
  const authors: NamedRef[] = [];
  const tags: NamedRef[] = [];
  const seen = new Set<string>();
  for (const raw of rawTags ?? []) {
    const tag = parseEhentaiTag(raw);
    if (!tag) continue;
    const key = `${tag.namespace}:${tag.name}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const ref: NamedRef = { id: key, name: tag.name };
    if (tag.namespace === "artist") {
      authors.push(ref);
    } else {
      tags.push(ref);
    }
  }
  return { authors, tags };
}

function extractSearchTitle(row: string): string | undefined {
  for (const match of row.matchAll(/<div\b[^>]*>/gi)) {
    if (!hasClass(match[0], "glink")) continue;
    const start = (match.index ?? 0) + match[0].length;
    const end = row.indexOf("</div>", start);
    if (end < 0) continue;
    const title = collapseWhitespace(decodeHtmlEntities(row.slice(start, end).replace(/<[^>]*>/g, " ")));
    if (title) return title;
  }
  return undefined;
}

function extractThumb(row: string): string {
  const cell = /<td\b[^>]*>([\s\S]*?)<\/td>/gi;
  const cells = [...row.matchAll(cell)];
  const thumbCell = cells.find((match) => hasClass(match[0].slice(0, match[0].indexOf(">") + 1), "gl2c"));
  const scope = thumbCell?.[1] ?? row;
  for (const match of scope.matchAll(/<img\b[^>]*>/gi)) {
    const src =
      attrValue(match[0], "data-src")?.trim() || attrValue(match[0], "src")?.trim() || "";
    if (src && !src.startsWith("data:")) return absoluteUrl(src);
  }
  return "";
}

function extractNextCursor(html: string): string | undefined {
  let fallback: string | undefined;
  for (const match of html.matchAll(/<a\b[^>]*>/gi)) {
    const id = attrValue(match[0], "id");
    if (id !== "dnext" && id !== "unext") continue;
    const href = attrValue(match[0], "href")?.trim();
    if (!href) continue;
    if (id === "dnext") return absoluteUrl(href);
    fallback ??= absoluteUrl(href);
  }
  return fallback;
}

export function parseEhentaiSearchHtml(html: string, now = Date.now()): EhentaiSearchParseResult {
  const items: MediaItem[] = [];
  const seen = new Set<string>();
  for (const rowMatch of html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const row = rowMatch[1];
    if (!/class="[^"]*\bgl3c\b/i.test(row)) continue;
    const linkMatch = /<a\b[^>]*href="([^"]*\/g\/(\d+)\/([0-9a-fA-F]{10})\/?[^"]*)"[^>]*>/i.exec(row);
    if (!linkMatch) continue;
    const gid = linkMatch[2];
    const token = linkMatch[3].toLowerCase();
    const externalId = `${gid}-${token}`;
    if (seen.has(externalId)) continue;
    seen.add(externalId);

    const rawTags: string[] = [];
    for (const tagMatch of row.matchAll(/<div\b[^>]*>/gi)) {
      if (!hasClass(tagMatch[0], "gt")) continue;
      const title = attrValue(tagMatch[0], "title");
      if (title) rawTags.push(title);
    }
    const { authors, tags } = splitTags(rawTags);
    const title = extractSearchTitle(row) ?? `#${gid}`;

    items.push({
      id: `ehentai:${externalId}`,
      sourceId: "ehentai",
      externalId,
      kind: "manga",
      title,
      coverUrl: extractThumb(row),
      coverReferer: REFERER,
      authors,
      tags,
      updatedAt: now,
    });
  }
  return { items, nextCursor: extractNextCursor(html) };
}

export function parseEhentaiGalleryHtml(html: string, gid: string): EhentaiGalleryPageLink[] {
  const links: EhentaiGalleryPageLink[] = [];
  const seen = new Set<number>();
  for (const match of html.matchAll(/<a\b[^>]*>/gi)) {
    const href = attrValue(match[0], "href")?.trim();
    if (!href) continue;
    const path = /\/s\/[0-9a-z]+\/(\d+)-(\d+)(?:[/?#]|$)/i.exec(href);
    if (!path || path[1] !== gid) continue;
    const number = positiveInteger(path[2]);
    if (number === undefined || seen.has(number)) continue;
    seen.add(number);
    links.push({ number, url: absoluteUrl(href) });
  }
  return links;
}

export function parseEhentaiGdata(
  response: GdataResponse,
  externalId: string,
  now = Date.now(),
): MediaDetailResult {
  const workId = parseEhentaiWorkId(externalId);
  const [gid] = workId.split("-");
  const meta = response.gmetadata?.[0];
  if (!meta) throw new Error(`E-Hentai gallery ${workId} not found`);
  const title = collapseWhitespace(meta.title ?? "") || `#${gid}`;
  const { authors, tags } = splitTags(meta.tags);
  const pageCount = positiveInteger(meta.filecount);
  const posted = positiveInteger(meta.posted);
  const item: MediaItem = {
    id: `ehentai:${workId}`,
    sourceId: "ehentai",
    externalId: workId,
    kind: "manga",
    title,
    coverUrl: meta.thumb ? absoluteUrl(meta.thumb) : "",
    coverReferer: REFERER,
    authors,
    tags,
    updatedAt: posted !== undefined ? posted * 1000 : now,
  };
  const chapter: Chapter = {
    id: `ehentai:${workId}:${workId}`,
    mediaId: item.id,
    externalId: workId,
    index: 0,
    title,
    pageCount,
  };
  return { item, chapters: [chapter] };
}

export function createEhentaiSource(transport: HttpTransport = nativeHttpTransport): SourceAdapter {
  async function fetchHtml(url: string): Promise<string> {
    const response = await transport.fetch({
      url,
      method: "GET",
      headers: HTML_HEADERS,
      timeoutMs: 20_000,
    });
    if (response.status < 200 || response.status >= 300) {
      throw httpStatusError(response.status, url);
    }
    return response.bodyText;
  }

  async function fetchGdata(externalId: string): Promise<GdataItem> {
    const workId = parseEhentaiWorkId(externalId);
    const [gid, token] = workId.split("-");
    const response = await transport.fetch({
      url: API_URL,
      method: "POST",
      headers: GDATA_HEADERS,
      body: JSON.stringify({
        method: "gdata",
        gidlist: [[Number(gid), token]],
        namespace: 1,
      }),
      timeoutMs: 20_000,
    });
    if (response.status < 200 || response.status >= 300) {
      throw httpStatusError(response.status, API_URL);
    }
    const parsed = JSON.parse(response.bodyText) as GdataResponse;
    if (parsed.error) throw new Error(parsed.error);
    const meta = parsed.gmetadata?.[0];
    if (!meta) throw new Error(`E-Hentai gallery ${workId} not found`);
    return meta;
  }

  function toPageResult(html: string): PageResult<MediaItem> {
    const parsed = parseEhentaiSearchHtml(html);
    return {
      items: parsed.items,
      hasNext: parsed.nextCursor !== undefined,
      nextCursor: parsed.nextCursor,
    };
  }

  async function readDetail(externalId: string): Promise<MediaDetailResult> {
    const workId = parseEhentaiWorkId(externalId);
    const meta = await fetchGdata(workId);
    return parseEhentaiGdata({ gmetadata: [meta] }, workId);
  }

  return {
    id: "ehentai",
    name: "E-Hentai",
    kinds: ["manga"] as readonly MediaKind[],
    defaultReferer: REFERER,
    browseTabs: ["latest"],

    async discover(_kind, _tab, cursor) {
      return toPageResult(await fetchHtml(cursor ?? `${SITE_BASE}/`));
    },

    async search(_kind, query, cursor) {
      const keyword = query.trim();
      if (!keyword) return { items: [], hasNext: false };
      if (!cursor) {
        const directId = parseEhentaiDirectId(keyword);
        if (directId) {
          try {
            const detail = await readDetail(directId);
            return { items: [detail.item], hasNext: false };
          } catch {
            // Fall through to a normal keyword search when the direct open fails.
          }
        }
      }
      const url =
        cursor ??
        `${SITE_BASE}/?f_search=${encodeURIComponent(keyword)}&inline_set=dm_l`;
      return toPageResult(await fetchHtml(url));
    },

    async getDetail(externalId) {
      return readDetail(externalId);
    },

    async getMangaPages(chapterExternalId): Promise<ImageAsset[]> {
      const workId = parseEhentaiWorkId(chapterExternalId);
      const [gid, token] = workId.split("-");
      const meta = await fetchGdata(workId);
      const count = positiveInteger(meta.filecount) ?? 0;
      if (count === 0) throw new Error(`E-Hentai gallery ${workId} has no pages`);

      const pageCount = Math.ceil(count / GALLERY_PAGE_SIZE);
      const pages = new Map<number, ImageAsset>();
      for (let index = 0; index < pageCount; index += 1) {
        const url = `${SITE_BASE}/g/${gid}/${token}/${index > 0 ? `?p=${index}` : ""}`;
        const html = await fetchHtml(url);
        for (const link of parseEhentaiGalleryHtml(html, gid)) {
          if (pages.has(link.number)) continue;
          pages.set(link.number, { url: link.url, referer: REFERER });
        }
      }
      if (pages.size === 0) throw new Error(`E-Hentai gallery ${workId} has no pages`);
      return [...pages.entries()]
        .sort(([left], [right]) => left - right)
        .map(([, asset]) => asset);
    },
  };
}
