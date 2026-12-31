import type { HttpFetchRequest, HttpFetchResponse } from "./bridge";
import { IMAGE_SITES, SEARCH_SITES } from "./pixivSettings";

export type PixivSpeedGroup = "search" | "image";

export interface PixivSpeedMeasurement {
  group: PixivSpeedGroup;
  site: string;
  status: "ok" | "failed";
  /** Round-trip time in milliseconds; present only when `status` is "ok". */
  latencyMs?: number;
}

export interface PixivSpeedReport {
  search: PixivSpeedMeasurement[];
  image: PixivSpeedMeasurement[];
  fastest: { search?: string; image?: string };
  /** No Pixiv image URL could be taken from a successful search probe. */
  imageUnavailable: boolean;
}

export interface PixivSpeedTransport {
  fetch(req: HttpFetchRequest): Promise<HttpFetchResponse>;
}

export interface PixivSpeedTestOptions {
  transport: PixivSpeedTransport;
  /** Injectable clock for deterministic tests. Defaults to `Date.now`. */
  now?: () => number;
}

/** Neutral query used only to exercise the two search routes. */
const SEARCH_PROBE_QUERY = "test";
const PIXIV_REFERER = "https://www.pixiv.net/";
const PROBE_TIMEOUT_MS = 15_000;
const PIXIV_IMAGE_PATH =
  /^https?:\/\/(?:(?:[a-z0-9-]+\.)+pximg\.net|i\.pixiv\.(?:re|nl|cat))(\/.*)$/i;

interface SearchProbe {
  transport: PixivSpeedTransport;
  now: () => number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Only Pixiv CDN paths are probes; a third-party search response must not pick the hosts we contact. */
function pixivImageUrl(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return PIXIV_IMAGE_PATH.test(trimmed) ? trimmed : undefined;
}

function searchProbeUrl(site: string): string {
  const query = encodeURIComponent(SEARCH_PROBE_QUERY);
  if (site === "official") {
    return (
      `https://www.pixiv.net/ajax/search/illustrations/${query}` +
      `?word=${query}&order=date_d&mode=all&p=1&s_mode=s_tag&type=illust&lang=zh`
    );
  }
  return (
    `https://hibiapi.getloli.com/api/pixiv/search?word=${query}` +
    `&mode=partial_match_for_tags&order=date_desc&page=1`
  );
}

function searchProbeHeaders(site: string): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: "application/json",
    "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8",
  };
  if (site === "official") headers.Referer = PIXIV_REFERER;
  return headers;
}

interface SearchResponseReading {
  valid: boolean;
  imageUrl?: string;
}

function readSearchResponse(site: string, bodyText: string): SearchResponseReading {
  let payload: unknown;
  try {
    payload = JSON.parse(bodyText);
  } catch {
    return { valid: false };
  }
  if (!isRecord(payload)) return { valid: false };

  if (site === "official") {
    const data = isRecord(payload.body) && isRecord(payload.body.illust)
      ? payload.body.illust.data
      : undefined;
    if (!Array.isArray(data)) return { valid: false };
    for (const entry of data) {
      const url = isRecord(entry) ? pixivImageUrl(entry.url) : undefined;
      if (url) return { valid: true, imageUrl: url };
    }
    return { valid: true };
  }

  const works = payload.illusts;
  if (!Array.isArray(works)) return { valid: false };
  for (const work of works) {
    if (!isRecord(work) || !isRecord(work.image_urls)) continue;
    const url = pixivImageUrl(work.image_urls.medium)
      ?? pixivImageUrl(work.image_urls.large)
      ?? pixivImageUrl(work.image_urls.square_medium);
    if (url) return { valid: true, imageUrl: url };
  }
  return { valid: true };
}

function imageProbeUrl(imageUrl: string, site: string): string | null {
  const match = PIXIV_IMAGE_PATH.exec(imageUrl);
  if (!match) return null;
  return `https://${site === "official" ? "i.pximg.net" : site}${match[1]}`;
}

function elapsed(now: () => number, startedAt: number): number {
  return Math.max(0, Math.round(now() - startedAt));
}

async function probeSearch(
  site: string,
  probe: SearchProbe,
): Promise<{ measurement: PixivSpeedMeasurement; imageUrl?: string }> {
  const startedAt = probe.now();
  try {
    const response = await probe.transport.fetch({
      url: searchProbeUrl(site),
      method: "GET",
      headers: searchProbeHeaders(site),
      timeoutMs: PROBE_TIMEOUT_MS,
    });
    const latencyMs = elapsed(probe.now, startedAt);
    if (response.status < 200 || response.status >= 300) {
      return { measurement: { group: "search", site, status: "failed" } };
    }
    const reading = readSearchResponse(site, response.bodyText);
    if (!reading.valid) {
      return { measurement: { group: "search", site, status: "failed" } };
    }
    return {
      measurement: { group: "search", site, status: "ok", latencyMs },
      imageUrl: reading.imageUrl,
    };
  } catch {
    return { measurement: { group: "search", site, status: "failed" } };
  }
}

async function probeImage(
  site: string,
  imageUrl: string,
  probe: SearchProbe,
): Promise<PixivSpeedMeasurement> {
  const url = imageProbeUrl(imageUrl, site);
  if (!url) return { group: "image", site, status: "failed" };
  const startedAt = probe.now();
  try {
    const response = await probe.transport.fetch({
      url,
      method: "HEAD",
      headers: {
        Accept: "image/avif,image/webp,image/apng,image/*,*/*;q=0.8",
        Referer: PIXIV_REFERER,
      },
      timeoutMs: PROBE_TIMEOUT_MS,
    });
    if (response.status < 200 || response.status >= 300) {
      return { group: "image", site, status: "failed" };
    }
    return {
      group: "image",
      site,
      status: "ok",
      latencyMs: elapsed(probe.now, startedAt),
    };
  } catch {
    return { group: "image", site, status: "failed" };
  }
}

/** Return the fastest successful site; ties keep the candidate order shown to the user. */
export function fastestPixivSite(
  results: readonly PixivSpeedMeasurement[],
): string | undefined {
  let fastest: PixivSpeedMeasurement | undefined;
  for (const result of results) {
    if (result.status !== "ok" || result.latencyMs === undefined) continue;
    if (!fastest || result.latencyMs < (fastest.latencyMs ?? Number.POSITIVE_INFINITY)) {
      fastest = result;
    }
  }
  return fastest?.site;
}

/**
 * Probe both Pixiv search routes and every image host. A successful search response
 * supplies a current image path, so image probes use a real Pixiv CDN path instead
 * of a hardcoded illustration. Image probes start as soon as one is available.
 */
export async function testPixivSites(
  options: PixivSpeedTestOptions,
): Promise<PixivSpeedReport> {
  const probe: SearchProbe = {
    transport: options.transport,
    now: options.now ?? Date.now,
  };

  let resolveImageUrl!: (url: string | null) => void;
  const imageUrlPromise = new Promise<string | null>((resolve) => {
    resolveImageUrl = resolve;
  });
  let imageUrlSettled = false;
  let searchesFinished = 0;
  function settleImageUrl(url?: string): void {
    if (imageUrlSettled) return;
    if (url) {
      imageUrlSettled = true;
      resolveImageUrl(url);
      return;
    }
    searchesFinished += 1;
    if (searchesFinished === SEARCH_SITES.length) {
      imageUrlSettled = true;
      resolveImageUrl(null);
    }
  }

  const searchPromise = Promise.all(
    SEARCH_SITES.map(async (site) => {
      const outcome = await probeSearch(site, probe);
      settleImageUrl(outcome.imageUrl);
      return outcome.measurement;
    }),
  );

  const imagePromise = imageUrlPromise.then(async (imageUrl) => {
    if (!imageUrl) {
      return { measurements: [] as PixivSpeedMeasurement[], unavailable: true };
    }
    const measurements = await Promise.all(
      IMAGE_SITES.map((site) => probeImage(site, imageUrl, probe)),
    );
    return { measurements, unavailable: false };
  });

  const [search, image] = await Promise.all([searchPromise, imagePromise]);
  return {
    search,
    image: image.measurements,
    fastest: {
      search: fastestPixivSite(search),
      image: fastestPixivSite(image.measurements),
    },
    imageUnavailable: image.unavailable,
  };
}
