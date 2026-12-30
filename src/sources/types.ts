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

export interface SourceAdapter {
  readonly id: string;
  readonly name: string;
  readonly kinds: readonly MediaKind[];
  readonly defaultReferer?: string;

  discover(kind: MediaKind, tab: string, cursor?: string): Promise<PageResult<MediaItem>>;
  search(kind: MediaKind, query: string, cursor?: string): Promise<PageResult<MediaItem>>;
  getDetail(externalId: string): Promise<MediaDetailResult>;

  getMangaPages?(chapterExternalId: string): Promise<ImageAsset[]>;
  getNovelContent?(chapterExternalId: string): Promise<NovelBlock[]>;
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
