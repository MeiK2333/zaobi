import { requestErrorCode } from "../../core/errors";
import {
  clearManhuabikaSession,
  manhuabikaToken,
  saveManhuabikaSession,
  type ManhuabikaAccount,
} from "../../core/manhuabikaSession";
import type { Chapter, ImageAsset, MediaItem, MediaKind, NamedRef } from "../../core/types";
import {
  SOURCE_INVALID_CREDENTIALS,
  SOURCE_LOGIN_REQUIRED,
  httpStatusError,
  nativeHttpTransport,
  type HttpTransport,
  type MediaDetailResult,
  type PageResult,
  type SearchOrder,
  type SourceAdapter,
} from "../types";

const SOURCE_ID = "manhuabika";
const SITE_ORIGIN = "https://manhuabika.com";
const REFERER = `${SITE_ORIGIN}/`;
// Public web-client protocol constants. The signature is an HMAC-SHA256 over the lower-cased
// method path, time, nonce, HTTP method, and API key.
const API_BASE = "https://picaapi.part26.art";
const API_KEY = "C69BAF41DA5ABD1FFEDC6D2FEA56B";
const SIGNATURE_SECRET =
  "~d}$Q7$eIni=V)9\\RK/P.RM4;9[7|@/CA}b~OW!3?EV`:<>M7pddUBL5n|0/*Cn";
const APP_VERSION = "20251017";
const APP_CHANNEL = "1";
const APP_UUID = "webUUIDv2";
const IMAGE_QUALITY = "medium";
const USER_AGENT =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36";

interface PicaImage {
  fileServer?: string;
  path?: string;
}

interface PicaComic {
  _id?: string;
  title?: string;
  author?: string;
  description?: string;
  categories?: string[];
  tags?: string[];
  thumb?: PicaImage | null;
  finished?: boolean;
  updated_at?: string;
}

interface PicaEpisode {
  _id?: string;
  title?: string;
  order?: number | string;
  updated_at?: string;
}

interface PicaPageDoc {
  _id?: string;
  media?: PicaImage | null;
}

interface PicaUser {
  _id?: string;
  email?: string;
  name?: string;
}

interface PicaPage<T> {
  docs?: T[];
  page?: number;
  pages?: number;
  total?: number;
  limit?: number;
}

interface PicaResponse<T> {
  code?: number;
  error?: string | number;
  message?: string;
  data?: T;
}

interface PicaComicListData {
  comics?: PicaPage<PicaComic>;
}

interface PicaDetailData {
  comic?: PicaComic;
}

interface PicaEpisodeListData {
  eps?: PicaPage<PicaEpisode>;
}

interface PicaPageListData {
  pages?: PicaPage<PicaPageDoc>;
}

interface PicaSignInData {
  token?: string;
  user?: PicaUser;
}

interface PicaProfileData {
  user?: PicaUser;
}

const SEARCH_SORTS: Record<SearchOrder, string> = {
  latest: "dd",
  oldest: "da",
  popular: "ld",
  favorites: "ld",
  views: "vd",
  relevance: "dd",
  updated: "dd",
  length: "dd",
};

function codedError(message: string, code: string): Error {
  const error = new Error(message);
  (error as Error & { code: string }).code = code;
  return error;
}

function apiError(message: string): Error {
  const error = new Error(message);
  (error as Error & { code: string }).code = "ERR_MANHUABIKA_API";
  return error;
}

function nonEmpty(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

function pageFromCursor(cursor: string | undefined): number {
  if (!cursor) return 1;
  const parsed = Number.parseInt(cursor, 10);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : 1;
}

function pageCount(value: unknown): number | undefined {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isInteger(parsed) && parsed >= 0 ? parsed : undefined;
}

function parseDate(raw: string | undefined, fallback: number): number {
  if (!raw) return fallback;
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function parseOptionalDate(raw: string | undefined): number | undefined {
  if (!raw) return undefined;
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) ? parsed : undefined;
}

/**
 * Recreate the web client's HMAC over the lower-cased path, time, nonce, HTTP method, and api key.
 * `pathAndQuery` has no leading slash, and the signature covers its query string.
 */
export function manhuabikaSignature(
  method: string,
  pathAndQuery: string,
  time: string,
  nonce: string,
): string {
  const message = `${pathAndQuery}${time}${nonce}${method}${API_KEY}`.toLowerCase();
  return crypto.createHmac("sha256", SIGNATURE_SECRET).update(message).digest("hex");
}

function requestHeaders(
  method: string,
  pathAndQuery: string,
  token: string,
): Record<string, string> {
  const time = String(Math.floor(Date.now() / 1000));
  const nonce = crypto.randomUUID().replaceAll("-", "");
  return {
    accept: "application/vnd.picacomic.com.v1+json",
    "accept-language": "zh-CN,zh;q=0.9",
    "app-channel": APP_CHANNEL,
    "app-platform": "android",
    "app-uuid": APP_UUID,
    "app-version": APP_VERSION,
    "cache-control": "no-cache",
    "content-type": "application/json; charset=UTF-8",
    dnt: "1",
    "image-quality": IMAGE_QUALITY,
    nonce,
    origin: SITE_ORIGIN,
    pragma: "no-cache",
    priority: "u=1, i",
    "sec-ch-ua": '"Google Chrome";v="159", "Not/A)Brand";v="8", "Chromium";v="159"',
    "sec-ch-ua-mobile": "?0",
    "sec-ch-ua-platform": '"macOS"',
    "sec-fetch-dest": "empty",
    "sec-fetch-mode": "cors",
    "sec-fetch-site": "cross-site",
    signature: manhuabikaSignature(method, pathAndQuery, time, nonce),
    time,
    "user-agent": USER_AGENT,
    ...(token ? { authorization: token } : {}),
  };
}

function createApi(transport: HttpTransport) {
  async function request<T>(
    method: "GET" | "POST",
    pathAndQuery: string,
    body?: unknown,
    explicitToken?: string | null,
  ): Promise<T> {
    const isSignIn = method === "POST" && pathAndQuery === "auth/sign-in";
    const token = explicitToken === undefined ? manhuabikaToken() : (explicitToken ?? "");
    if (!isSignIn && !token) {
      throw codedError("manhuabika requires sign-in", SOURCE_LOGIN_REQUIRED);
    }

    const url = `${API_BASE}/${pathAndQuery}`;
    const response = await transport.fetch({
      url,
      method,
      headers: requestHeaders(method, pathAndQuery, token),
      body: body === undefined ? undefined : JSON.stringify(body),
      timeoutMs: 20_000,
    });

    let envelope: PicaResponse<T> | null = null;
    try {
      envelope = JSON.parse(response.bodyText) as PicaResponse<T>;
    } catch {
      envelope = null;
    }
    const apiCode = typeof envelope?.code === "number" ? envelope.code : undefined;
    const apiMessage = nonEmpty(envelope?.message);
    const apiErrorCode = envelope?.error;

    if (response.status === 401 || apiCode === 401) {
      if (token && token === manhuabikaToken()) {
        await clearManhuabikaSession();
      }
      throw codedError("manhuabika sign-in required", SOURCE_LOGIN_REQUIRED);
    }
    if (
      isSignIn &&
      (response.status === 400 ||
        apiCode === 400 ||
        apiErrorCode === "1004" ||
        apiErrorCode === 1004)
    ) {
      throw codedError("invalid email or password", SOURCE_INVALID_CREDENTIALS);
    }
    if (response.status < 200 || response.status >= 300) {
      if (apiMessage) throw apiError(apiMessage);
      throw httpStatusError(response.status, url);
    }
    if (apiCode !== undefined && apiCode !== 200) {
      if (apiMessage) throw apiError(apiMessage);
      throw apiError(`manhuabika API error ${apiCode}`);
    }
    if (!envelope || envelope.data === undefined) {
      throw apiError("manhuabika returned an unexpected response");
    }
    return envelope.data;
  }

  return { request };
}

export function manhuabikaImageUrl(image: PicaImage | null | undefined): string {
  const fileServer = image?.fileServer?.trim();
  const rawPath = image?.path?.trim();
  if (!fileServer || !rawPath) return "";
  const server = fileServer.replace(/\/+$/, "");
  const relative = rawPath.replace(/^\/+/, "").replace(/^static\//, "");
  if (!relative) return "";
  return server.endsWith("/static") ? `${server}/${relative}` : `${server}/static/${relative}`;
}

export function normalizeManhuabikaComicId(raw: string): string {
  const id = raw.trim();
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) {
    throw new Error(`Invalid manhuabika comic id: ${raw}`);
  }
  return id;
}

export function parseManhuabikaChapterId(raw: string): { comicId: string; order: number } {
  const separator = raw.lastIndexOf(":");
  if (separator <= 0) throw new Error(`Invalid manhuabika chapter id: ${raw}`);
  const comicId = normalizeManhuabikaComicId(raw.slice(0, separator));
  const order = raw.slice(separator + 1);
  if (!/^\d{1,9}$/.test(order)) throw new Error(`Invalid manhuabika chapter id: ${raw}`);
  return { comicId, order: Number(order) };
}

function tagRefs(
  values: readonly string[] | undefined,
  prefix: "c" | "t",
  seen: Set<string>,
): NamedRef[] {
  if (!Array.isArray(values)) return [];
  const refs: NamedRef[] = [];
  for (const raw of values) {
    if (typeof raw !== "string") continue;
    const name = raw.trim();
    if (!name || seen.has(name)) continue;
    seen.add(name);
    refs.push({ id: `${prefix}:${name}`, name });
  }
  return refs;
}

export function parseManhuabikaComic(doc: PicaComic, now: number): MediaItem | null {
  const externalId = nonEmpty(doc._id);
  if (!externalId || !/^[A-Za-z0-9_-]+$/.test(externalId)) return null;

  const seen = new Set<string>();
  const tags = [
    ...tagRefs(doc.categories, "c", seen),
    ...tagRefs(doc.tags, "t", seen),
  ];
  const author = nonEmpty(doc.author);
  const summary = nonEmpty(doc.description);

  return {
    id: `${SOURCE_ID}:${externalId}`,
    sourceId: SOURCE_ID,
    externalId,
    kind: "manga",
    title: nonEmpty(doc.title) ?? "未命名",
    coverUrl: manhuabikaImageUrl(doc.thumb),
    coverReferer: REFERER,
    authors: author ? [{ id: author, name: author }] : [],
    tags,
    summary,
    status: doc.finished === true ? "completed" : doc.finished === false ? "ongoing" : "unknown",
    updatedAt: parseDate(doc.updated_at, now),
  };
}

export function parseManhuabikaChapters(
  comicId: string,
  episodes: readonly PicaEpisode[],
): Chapter[] {
  const normalizedComicId = normalizeManhuabikaComicId(comicId);
  const byOrder = new Map<number, PicaEpisode>();
  for (const episode of episodes) {
    const order = Number(episode.order);
    if (!Number.isInteger(order) || order < 0 || byOrder.has(order)) continue;
    byOrder.set(order, episode);
  }
  return [...byOrder.entries()]
    .sort(([left], [right]) => left - right)
    .map(([order, episode], index) => {
      const externalId = `${normalizedComicId}:${order}`;
      return {
        id: `${SOURCE_ID}:${normalizedComicId}:${externalId}`,
        mediaId: `${SOURCE_ID}:${normalizedComicId}`,
        externalId,
        index,
        title: nonEmpty(episode.title) ?? `第 ${order} 话`,
        publishedAt: parseOptionalDate(episode.updated_at),
      };
    });
}

export function parseManhuabikaPages(docs: readonly PicaPageDoc[]): ImageAsset[] {
  const seen = new Set<string>();
  const assets: ImageAsset[] = [];
  for (const doc of docs) {
    const url = manhuabikaImageUrl(doc.media);
    if (!url || seen.has(url)) continue;
    seen.add(url);
    assets.push({ url, referer: REFERER });
  }
  return assets;
}

function parseListPage(
  data: PicaPage<PicaComic> | undefined,
  page: number,
  now: number,
): PageResult<MediaItem> {
  const items = (Array.isArray(data?.docs) ? data.docs : [])
    .map((doc) => parseManhuabikaComic(doc, now))
    .filter((item): item is MediaItem => item !== null);
  const pages = pageCount(data?.pages) ?? 0;
  const hasNext = pages > page;
  return {
    items,
    hasNext,
    nextCursor: hasNext ? String(page + 1) : undefined,
  };
}

function parseAccount(user: PicaUser | undefined, fallbackEmail: string): ManhuabikaAccount {
  return {
    email: nonEmpty(user?.email) ?? fallbackEmail,
    name: nonEmpty(user?.name) ?? "",
  };
}

/**
 * Sign in through the Pica API and persist only the returned token and public account info.
 * The password is sent to the API and never stored.
 */
export async function signInManhuabika(
  email: string,
  password: string,
  transport: HttpTransport = nativeHttpTransport,
): Promise<ManhuabikaAccount> {
  const api = createApi(transport);
  const submittedEmail = email.trim();
  const data = await api.request<PicaSignInData>(
    "POST",
    "auth/sign-in",
    { email: submittedEmail, password },
    null,
  );
  const token = nonEmpty(data?.token);
  if (!token) throw apiError("manhuabika sign-in response has no token");

  let user = data.user;
  if (!user) {
    try {
      const profile = await api.request<PicaProfileData>("GET", "users/profile", undefined, token);
      user = profile?.user;
    } catch (error) {
      // A valid token still works when profile lookup fails; an invalid token must not be saved.
      if (requestErrorCode(error) === SOURCE_LOGIN_REQUIRED) throw error;
    }
  }

  const account = parseAccount(user, submittedEmail);
  await saveManhuabikaSession(token, account);
  return account;
}

export function createManhuabikaSource(
  transport: HttpTransport = nativeHttpTransport,
): SourceAdapter {
  const api = createApi(transport);

  async function queryComics(
    page: number,
    filter: { sort: string; category?: string; author?: string },
  ): Promise<PageResult<MediaItem>> {
    const params = [`page=${page}`];
    if (filter.category) params.push(`c=${encodeURIComponent(filter.category)}`);
    if (filter.author) params.push(`a=${encodeURIComponent(filter.author)}`);
    params.push(`s=${filter.sort}`);
    const data = await api.request<PicaComicListData>("GET", `comics?${params.join("&")}`);
    return parseListPage(data?.comics, page, Date.now());
  }

  async function searchComics(
    keyword: string,
    page: number,
    sort: string,
  ): Promise<PageResult<MediaItem>> {
    const data = await api.request<PicaComicListData>(
      "POST",
      `comics/advanced-search?page=${page}`,
      { keyword, sort },
    );
    return parseListPage(data?.comics, page, Date.now());
  }

  async function fetchEpisodes(comicId: string): Promise<PicaEpisode[]> {
    const episodes: PicaEpisode[] = [];
    let page = 1;
    while (true) {
      const data = await api.request<PicaEpisodeListData>(
        "GET",
        `comics/${encodeURIComponent(comicId)}/eps?page=${page}`,
      );
      const docs = Array.isArray(data?.eps?.docs) ? data.eps.docs : [];
      episodes.push(...docs);
      const pages = pageCount(data?.eps?.pages) ?? page;
      if (docs.length === 0 || pages <= page) break;
      page += 1;
    }
    return episodes;
  }

  return {
    id: SOURCE_ID,
    name: "哔咔漫画",
    kinds: ["manga"] as readonly MediaKind[],
    defaultReferer: REFERER,
    browseTabs: ["latest", "popular"],
    searchOrders: ["latest", "oldest", "popular", "views"],

    async discover(_kind, tab, cursor) {
      const page = pageFromCursor(cursor);
      const sort = tab === "popular" ? "ld" : "dd";
      return queryComics(page, { sort });
    },

    async search(_kind, query, cursor, order) {
      const keyword = query.trim();
      if (!keyword) return { items: [], hasNext: false };
      const page = pageFromCursor(cursor);
      return searchComics(keyword, page, SEARCH_SORTS[order ?? "latest"] ?? "dd");
    },

    async getDetail(externalId): Promise<MediaDetailResult> {
      const comicId = normalizeManhuabikaComicId(externalId);
      const data = await api.request<PicaDetailData>(
        "GET",
        `comics/${encodeURIComponent(comicId)}`,
      );
      const comic = data?.comic;
      if (!comic) throw apiError(`manhuabika comic ${comicId} not found`);
      const item = parseManhuabikaComic({ ...comic, _id: comic._id || comicId }, Date.now());
      if (!item) throw apiError(`manhuabika comic ${comicId} is malformed`);
      const episodes = await fetchEpisodes(comicId);
      return { item, chapters: parseManhuabikaChapters(comicId, episodes) };
    },

    async getMangaPages(chapterExternalId): Promise<ImageAsset[]> {
      const { comicId, order } = parseManhuabikaChapterId(chapterExternalId);
      const pages: ImageAsset[] = [];
      const seen = new Set<string>();
      let page = 1;
      while (true) {
        const data = await api.request<PicaPageListData>(
          "GET",
          `comics/${encodeURIComponent(comicId)}/order/${order}/pages?page=${page}`,
        );
        const docs = Array.isArray(data?.pages?.docs) ? data.pages.docs : [];
        for (const asset of parseManhuabikaPages(docs)) {
          if (seen.has(asset.url)) continue;
          seen.add(asset.url);
          pages.push(asset);
        }
        const total = pageCount(data?.pages?.pages) ?? page;
        if (docs.length === 0 || total <= page) break;
        page += 1;
      }
      if (pages.length === 0) {
        throw apiError(`manhuabika chapter ${chapterExternalId} has no pages`);
      }
      return pages;
    },

    async getAuthorWorks(authorId, cursor) {
      const author = authorId.trim();
      if (!author) return { items: [], hasNext: false };
      return queryComics(pageFromCursor(cursor), { sort: "dd", author });
    },

    async getTagWorks(tagId, cursor) {
      const raw = tagId.trim();
      if (!raw) return { items: [], hasNext: false };
      const page = pageFromCursor(cursor);
      if (raw.startsWith("t:")) {
        const keyword = raw.slice(2).trim();
        if (!keyword) return { items: [], hasNext: false };
        return searchComics(keyword, page, "dd");
      }
      const category = raw.startsWith("c:") ? raw.slice(2).trim() : raw;
      if (!category) return { items: [], hasNext: false };
      return queryComics(page, { sort: "dd", category });
    },
  };
}
