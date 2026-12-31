import { expect, test } from "nsh/test";
import type { HttpFetchRequest, HttpFetchResponse } from "./src/core/bridge";
import {
  fastestPixivSite,
  testPixivSites,
  type PixivSpeedMeasurement,
} from "./src/core/pixivSpeedTest";
import type { HttpTransport } from "./src/sources/types";

const IMAGE_URL = "https://i.pximg.net/c/250x250_80_a2/img-master/img/2026/probe_p0_master1200.jpg";

function response(url: string, status = 200, bodyText = ""): HttpFetchResponse {
  return { url, status, headers: {}, bodyText };
}

function officialSearchBody(imageUrl = IMAGE_URL) {
  return JSON.stringify({
    error: false,
    body: { illust: { data: [{ id: "1", url: imageUrl }], total: 1 } },
  });
}

function hibiSearchBody(imageUrl = IMAGE_URL) {
  return JSON.stringify({
    illusts: [{ id: 1, image_urls: { medium: imageUrl } }],
    next_url: null,
  });
}

test("Pixiv speed test probes both search routes and every image host", async () => {
  const requests: HttpFetchRequest[] = [];
  const transport: HttpTransport = {
    async fetch(req) {
      requests.push(req);
      if (req.url.startsWith("https://www.pixiv.net/ajax/search/illustrations/")) {
        return response(req.url, 200, officialSearchBody());
      }
      if (req.url === "https://hibiapi.getloli.com/api/pixiv/search?word=test&mode=partial_match_for_tags&order=date_desc&page=1") {
        return response(req.url, 500);
      }
      if (req.method === "HEAD") {
        if (req.url.startsWith("https://i.pixiv.re/") || req.url.startsWith("https://i.pixiv.nl/")) {
          return response(req.url);
        }
        return response(req.url, 503);
      }
      throw new Error(`unexpected request ${req.url}`);
    },
  };

  const report = await testPixivSites({ transport, now: () => 0 });

  expect(report.fastest.search).toBe("official");
  expect(report.fastest.image).toBe("i.pixiv.re");
  expect(report.imageUnavailable).toBe(false);
  expect(report.search.map((entry) => entry.site)).toEqual(["official", "hibiapi.getloli.com"]);
  expect(report.search[0].status).toBe("ok");
  expect(report.search[0].latencyMs).toBe(0);
  expect(report.search[1].status).toBe("failed");
  expect(report.image.map((entry) => entry.site)).toEqual([
    "official", "i.pixiv.re", "i.pixiv.nl", "i.pixiv.cat",
  ]);
  expect(report.image.map((entry) => entry.status)).toEqual(["failed", "ok", "ok", "failed"]);

  const searches = requests.filter((req) => req.method === "GET");
  expect(searches).toHaveLength(2);
  expect(searches[0].url).toBe(
    "https://www.pixiv.net/ajax/search/illustrations/test" +
    "?word=test&order=date_d&mode=all&p=1&s_mode=s_tag&type=illust&lang=zh",
  );
  expect(searches[0].headers?.Referer).toBe("https://www.pixiv.net/");
  expect(searches[1].url).toBe(
    "https://hibiapi.getloli.com/api/pixiv/search?word=test&mode=partial_match_for_tags&order=date_desc&page=1",
  );
  expect(searches[1].headers?.Referer).toBe(undefined);
  expect(searches[0].timeoutMs).toBeGreaterThan(0);

  const imageRequests = requests.filter((req) => req.method === "HEAD");
  expect(imageRequests).toHaveLength(4);
  expect(imageRequests.map((req) => req.url)).toEqual([
    `https://i.pximg.net/c/250x250_80_a2/img-master/img/2026/probe_p0_master1200.jpg`,
    `https://i.pixiv.re/c/250x250_80_a2/img-master/img/2026/probe_p0_master1200.jpg`,
    `https://i.pixiv.nl/c/250x250_80_a2/img-master/img/2026/probe_p0_master1200.jpg`,
    `https://i.pixiv.cat/c/250x250_80_a2/img-master/img/2026/probe_p0_master1200.jpg`,
  ]);
  expect(imageRequests[0].headers?.Referer).toBe("https://www.pixiv.net/");
});

test("Pixiv speed test uses Hibi's current image when the official route fails", async () => {
  const requests: HttpFetchRequest[] = [];
  const hibiImage = "https://i.pximg.net/c/540x540_70/img-master/img/2026/hibi_probe.jpg";
  const transport: HttpTransport = {
    async fetch(req) {
      requests.push(req);
      if (req.url.startsWith("https://www.pixiv.net/")) {
        return response(req.url, 503);
      }
      if (req.url.startsWith("https://hibiapi.getloli.com/")) {
        return response(req.url, 200, hibiSearchBody(hibiImage));
      }
      if (req.method === "HEAD") {
        return response(req.url);
      }
      throw new Error(`unexpected request ${req.url}`);
    },
  };

  const report = await testPixivSites({ transport, now: () => 0 });

  expect(report.fastest.search).toBe("hibiapi.getloli.com");
  expect(report.imageUnavailable).toBe(false);
  expect(report.fastest.image).toBe("official");
  expect(report.image.every((entry) => entry.status === "ok")).toBe(true);
  const imageRequests = requests.filter((req) => req.method === "HEAD");
  expect(imageRequests).toHaveLength(4);
  expect(imageRequests.every((req) => req.url.endsWith("/c/540x540_70/img-master/img/2026/hibi_probe.jpg"))).toBe(true);
});

test("Pixiv speed test keeps third-party image URLs and skips image probes without a probe image", async () => {
  const requests: HttpFetchRequest[] = [];
  const transport: HttpTransport = {
    async fetch(req) {
      requests.push(req);
      if (req.url.startsWith("https://www.pixiv.net/")) {
        return response(req.url, 200, officialSearchBody("https://evil.example/probe.jpg"));
      }
      if (req.url.startsWith("https://hibiapi.getloli.com/")) {
        return response(req.url, 200, JSON.stringify({ error: true }));
      }
      throw new Error(`unexpected image request ${req.url}`);
    },
  };

  const report = await testPixivSites({ transport, now: () => 0 });

  expect(report.search[0].status).toBe("ok");
  expect(report.search[1].status).toBe("failed");
  expect(report.image).toEqual([]);
  expect(report.imageUnavailable).toBe(true);
  expect(report.fastest.image).toBe(undefined);
  expect(requests.some((req) => req.method === "HEAD")).toBe(false);
  expect(requests.some((req) => req.url.includes("evil.example"))).toBe(false);
});

test("Pixiv speed test keeps the first site on ties and ignores failed probes", () => {
  const measurement = (
    site: string,
    status: PixivSpeedMeasurement["status"],
    latencyMs?: number,
  ): PixivSpeedMeasurement => ({ group: "image", site, status, latencyMs });

  expect(fastestPixivSite([
    measurement("slow", "ok", 300),
    measurement("failed", "failed"),
    measurement("fast", "ok", 120),
    measurement("tie", "ok", 120),
  ])).toBe("fast");
  expect(fastestPixivSite([
    measurement("failed", "failed"),
    measurement("slow", "ok", 300),
  ])).toBe("slow");
  expect(fastestPixivSite([measurement("failed", "failed")])).toBe(undefined);
});
