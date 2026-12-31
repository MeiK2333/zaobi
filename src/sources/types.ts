import { Http, type HttpFetchRequest, type HttpFetchResponse } from "../core/bridge";
import type { Chapter, ImageAsset, MediaItem, MediaKind, NovelBlock } from "../core/types";

export interface HttpTransport {
  fetch(req: HttpFetchRequest): Promise<HttpFetchResponse>;
}

export const nativeHttpTransport: HttpTransport = {
  fetch: (req) => Http.fetch(req),
};

export interface PageResult<T> {
  items: T[];
  hasNext: boolean;
  nextCursor?: string;
}

export interface MediaDetailResult {
  item: MediaItem;
  chapters?: Chapter[];
  images?: ImageAsset[];
}

export type BrowseTab = "popular" | "latest" | "daily" | "rookie" | "weekly" | "recommended" | "updated";
export type SearchOrder = "latest" | "oldest" | "popular" | "relevance" | "views" | "favorites" | "updated" | "length";

/** A site returned no readable novel blocks; the reader presents this as a retryable failure. */
export const NOVEL_CONTENT_EMPTY = "ERR_NOVEL_CONTENT_EMPTY";

/** A source requires the user to accept an adult-content warning before returning this resource. */
export const ADULT_CONTENT_CONFIRMATION = "ERR_ADULT_CONTENT_CONFIRMATION";

export interface SourceRequestOptions {
  /** The user accepted the source's adult-content warning for this work in the current session. */
  adultContentConfirmed?: boolean;
}

/** Read the stable failure code a source attached to an error, if any. */
export function sourceErrorCode(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null || !("code" in error)) return undefined;
  const code = (error as { code?: unknown }).code;
  return typeof code === "string" ? code : undefined;
}

export interface SourceAdapter {
  readonly id: string;
  readonly name: string;
  readonly kinds: readonly MediaKind[];
  readonly defaultReferer?: string;
  /** Real browse categories in display order; the first is the default. */
  readonly browseTabs?: readonly BrowseTab[];
  /** Real search orders in display order; the first is the default. Omit when search order is fixed. */
  readonly searchOrders?: readonly SearchOrder[];

  discover(kind: MediaKind, tab: string, cursor?: string): Promise<PageResult<MediaItem>>;
  search(kind: MediaKind, query: string, cursor?: string, order?: SearchOrder): Promise<PageResult<MediaItem>>;
  getDetail(externalId: string, options?: SourceRequestOptions): Promise<MediaDetailResult>;

  getMangaPages?(chapterExternalId: string): Promise<ImageAsset[]>;
  getNovelContent?(chapterExternalId: string, options?: SourceRequestOptions): Promise<NovelBlock[]>;
  getAuthorWorks?(authorId: string, cursor?: string): Promise<PageResult<MediaItem>>;
  getTagWorks?(tag: string, cursor?: string): Promise<PageResult<MediaItem>>;
}

export const DEFAULT_USER_AGENT =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

export async function fetchJson<T>(
  transport: HttpTransport,
  url: string,
  headers?: Record<string, string>,
): Promise<T> {
  const response = await transport.fetch({
    url,
    method: "GET",
    headers: {
      Accept: "application/json",
      "User-Agent": DEFAULT_USER_AGENT,
      ...headers,
    },
    timeoutMs: 15_000,
  });

  if (response.status < 200 || response.status >= 300) {
    throw new Error(`HTTP ${response.status} from ${url}`);
  }

  return JSON.parse(response.bodyText) as T;
}
