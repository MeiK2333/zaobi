import { Storage } from "nsh";
import { expect, test } from "nsh/test";
import {
  clearManhuabikaSession,
  loadManhuabikaSession,
  manhuabikaSession,
  saveManhuabikaSession,
} from "./src/core/manhuabikaSession";
import {
  createManhuabikaSource,
  manhuabikaImageUrl,
  manhuabikaSignature,
  parseManhuabikaChapterId,
  parseManhuabikaChapters,
  parseManhuabikaComic,
  parseManhuabikaPages,
  signInManhuabika,
} from "./src/sources/manga/manhuabika";
import {
  SOURCE_INVALID_CREDENTIALS,
  SOURCE_LOGIN_REQUIRED,
  type HttpTransport,
} from "./src/sources/types";

const API_BASE = "https://picaapi.part26.art";
const COMIC_ID = "64a1b2c3d4e5f60718293a4b";
const NOW = Date.parse("2026-12-31T19:00:00+08:00");

const comicDoc = {
  _id: COMIC_ID,
  title: "测试漫画",
  author: "作者甲",
  description: "一段简介",
  categories: ["短篇", "纯爱"],
  tags: ["校园", "纯爱"],
  thumb: { fileServer: "https://storage-b.picacomic.com", path: "comics/thumb.jpg" },
  finished: true,
  updated_at: "2026-12-30T12:00:00.000Z",
};

function jsonResponse(url: string, body: unknown, status = 200) {
  return { url, status, headers: {}, bodyText: JSON.stringify(body) };
}

test("Manhuabika signs requests exactly like the web client", () => {
  expect(
    manhuabikaSignature(
      "POST",
      "auth/sign-in",
      "1798716873",
      "ece37380ea014ee2927224fabda2dc34",
    ),
  ).toBe("4bcfcb98e83a3cde08af629d2412e71243aa925584cdab65914fc1b571764544");
});

test("Manhuabika parses comics, chapters and page images", () => {
  expect(parseManhuabikaComic(comicDoc, NOW)).toEqual({
    id: `manhuabika:${COMIC_ID}`,
    sourceId: "manhuabika",
    externalId: COMIC_ID,
    kind: "manga",
    title: "测试漫画",
    coverUrl: "https://storage-b.picacomic.com/static/comics/thumb.jpg",
    coverReferer: "https://manhuabika.com/",
    authors: [{ id: "作者甲", name: "作者甲" }],
    tags: [
      { id: "c:短篇", name: "短篇" },
      { id: "c:纯爱", name: "纯爱" },
      { id: "t:校园", name: "校园" },
    ],
    summary: "一段简介",
    status: "completed",
    updatedAt: Date.parse("2026-12-30T12:00:00.000Z"),
  });
  expect(parseManhuabikaComic({ ...comicDoc, _id: "bad/id" }, NOW)).toBe(null);
  expect(parseManhuabikaComic({ ...comicDoc, updated_at: "not a date" }, NOW)!.updatedAt).toBe(NOW);

  expect(
    manhuabikaImageUrl({ fileServer: "https://storage-b.picacomic.com/static/", path: "static/a.jpg" }),
  ).toBe("https://storage-b.picacomic.com/static/a.jpg");
  expect(manhuabikaImageUrl({ fileServer: "", path: "a.jpg" })).toBe("");

  expect(
    parseManhuabikaChapters(COMIC_ID, [
      { order: 2, title: "第二话" },
      { order: 1, title: "" },
      { order: 1, title: "重复" },
    ]),
  ).toEqual([
    {
      id: `manhuabika:${COMIC_ID}:${COMIC_ID}:1`,
      mediaId: `manhuabika:${COMIC_ID}`,
      externalId: `${COMIC_ID}:1`,
      index: 0,
      title: "第 1 话",
    },
    {
      id: `manhuabika:${COMIC_ID}:${COMIC_ID}:2`,
      mediaId: `manhuabika:${COMIC_ID}`,
      externalId: `${COMIC_ID}:2`,
      index: 1,
      title: "第二话",
    },
  ]);
  expect(parseManhuabikaChapterId(`${COMIC_ID}:2`)).toEqual({ comicId: COMIC_ID, order: 2 });
  expect(() => parseManhuabikaChapterId("../escape:1")).toThrow();
  expect(() => parseManhuabikaChapterId(`${COMIC_ID}:x`)).toThrow();

  expect(
    parseManhuabikaPages([
      { media: { fileServer: "https://storage-b.picacomic.com", path: "pages/1.jpg" } },
      { media: { fileServer: "https://storage-b.picacomic.com", path: "pages/1.jpg" } },
      { media: { fileServer: "https://storage-b.picacomic.com", path: "pages/2.jpg" } },
      { media: null },
    ]),
  ).toEqual([
    { url: "https://storage-b.picacomic.com/static/pages/1.jpg", referer: "https://manhuabika.com/" },
    { url: "https://storage-b.picacomic.com/static/pages/2.jpg", referer: "https://manhuabika.com/" },
  ]);
});

test("Manhuabika discovery and search send signed requests with pagination", async () => {
  await saveManhuabikaSession("test-token", { email: "reader@example.com", name: "Reader" });
  try {
    const calls: Array<{
      url: string;
      method?: string | null;
      headers?: Record<string, string> | null;
      body?: string | null;
    }> = [];
    const transport: HttpTransport = {
      async fetch(req) {
        calls.push(req);
        return jsonResponse(req.url, {
          code: 200,
          data: { comics: { docs: [comicDoc], page: 1, pages: 2, total: 2, limit: 1 } },
        });
      },
    };
    const source = createManhuabikaSource(transport);

    const page = await source.discover("manga", "latest");
    expect(page.items.map((item) => item.id)).toEqual([`manhuabika:${COMIC_ID}`]);
    expect(page.hasNext).toBe(true);
    expect(page.nextCursor).toBe("2");

    const first = calls[0];
    expect(first.url).toBe(`${API_BASE}/comics?page=1&s=dd`);
    expect(first.method).toBe("GET");
    expect(first.body).toBe(undefined);
    const headers = first.headers!;
    expect(headers.authorization).toBe("test-token");
    expect(headers["app-channel"]).toBe("1");
    expect(headers["app-platform"]).toBe("android");
    expect(headers["app-uuid"]).toBe("webUUIDv2");
    expect(headers["app-version"]).toBe("20251017");
    expect(headers["image-quality"]).toBe("medium");
    expect(headers.origin).toBe("https://manhuabika.com");
    expect(headers.time).toMatch(/^\d+$/);
    expect(headers.nonce).toMatch(/^[a-z0-9]{32}$/);
    expect(headers.signature).toBe(
      manhuabikaSignature("GET", "comics?page=1&s=dd", headers.time, headers.nonce),
    );

    await source.discover("manga", "popular", page.nextCursor);
    expect(calls[1].url).toBe(`${API_BASE}/comics?page=2&s=ld`);

    const searched = await source.search("manga", "  测试  ", undefined, "views");
    expect(searched.items.length).toBe(1);
    const searchCall = calls[2];
    expect(searchCall.url).toBe(`${API_BASE}/comics/advanced-search?page=1`);
    expect(searchCall.method).toBe("POST");
    expect(JSON.parse(searchCall.body!)).toEqual({ keyword: "测试", sort: "vd" });
    expect(searchCall.headers!.signature).toBe(
      manhuabikaSignature(
        "POST",
        "comics/advanced-search?page=1",
        searchCall.headers!.time,
        searchCall.headers!.nonce,
      ),
    );
  } finally {
    await clearManhuabikaSession();
  }
});

test("Manhuabika detail reads every episode page and chapter pages", async () => {
  await saveManhuabikaSession("test-token", { email: "reader@example.com", name: "Reader" });
  try {
    const requests: string[] = [];
    const transport: HttpTransport = {
      async fetch(req) {
        requests.push(req.url);
        if (req.url === `${API_BASE}/comics/${COMIC_ID}`) {
          return jsonResponse(req.url, { code: 200, data: { comic: comicDoc } });
        }
        if (req.url.includes(`/comics/${COMIC_ID}/eps?page=1`)) {
          return jsonResponse(req.url, {
            code: 200,
            data: { eps: { docs: [{ order: 2, title: "第二话" }], page: 1, pages: 2 } },
          });
        }
        if (req.url.includes(`/comics/${COMIC_ID}/eps?page=2`)) {
          return jsonResponse(req.url, {
            code: 200,
            data: { eps: { docs: [{ order: 1, title: "第一话" }], page: 2, pages: 2 } },
          });
        }
        if (req.url.includes(`/comics/${COMIC_ID}/order/1/pages?page=1`)) {
          return jsonResponse(req.url, {
            code: 200,
            data: {
              pages: {
                docs: [
                  { media: { fileServer: "https://storage-b.picacomic.com", path: "pages/1.jpg" } },
                ],
                page: 1,
                pages: 2,
              },
            },
          });
        }
        if (req.url.includes(`/comics/${COMIC_ID}/order/1/pages?page=2`)) {
          return jsonResponse(req.url, {
            code: 200,
            data: {
              pages: {
                docs: [
                  { media: { fileServer: "https://storage-b.picacomic.com", path: "pages/2.jpg" } },
                ],
                page: 2,
                pages: 2,
              },
            },
          });
        }
        throw new Error(`unexpected request ${req.url}`);
      },
    };
    const source = createManhuabikaSource(transport);
    const detail = await source.getDetail(COMIC_ID);
    expect(detail.item.title).toBe("测试漫画");
    expect(detail.chapters!.map((chapter) => chapter.title)).toEqual(["第一话", "第二话"]);
    const pages = await source.getMangaPages!(detail.chapters![0].externalId);
    expect(pages.map((page) => page.url)).toEqual([
      "https://storage-b.picacomic.com/static/pages/1.jpg",
      "https://storage-b.picacomic.com/static/pages/2.jpg",
    ]);
    expect(requests.filter((url) => url.includes("/eps?page=")).length).toBe(2);
    expect(requests.filter((url) => url.includes("/pages?page=")).length).toBe(2);
  } finally {
    await clearManhuabikaSession();
  }
});

test("Manhuabika sign-in saves only the issued token and public profile", async () => {
  await clearManhuabikaSession();
  try {
    const calls: Array<{
      url: string;
      method?: string | null;
      headers?: Record<string, string> | null;
      body?: string | null;
    }> = [];
    const transport: HttpTransport = {
      async fetch(req) {
        calls.push(req);
        if (req.url === `${API_BASE}/auth/sign-in`) {
          expect(req.method).toBe("POST");
          expect(req.headers?.authorization).toBe(undefined);
          expect(JSON.parse(req.body!)).toEqual({
            email: "reader@example.com",
            password: "hunter2",
          });
          expect(req.headers!.signature).toBe(
            manhuabikaSignature("POST", "auth/sign-in", req.headers!.time, req.headers!.nonce),
          );
          return jsonResponse(req.url, { code: 200, data: { token: "issued-token" } });
        }
        if (req.url === `${API_BASE}/users/profile`) {
          expect(req.headers?.authorization).toBe("issued-token");
          return jsonResponse(req.url, {
            code: 200,
            data: { user: { email: "reader@example.com", name: "Reader" } },
          });
        }
        throw new Error(`unexpected request ${req.url}`);
      },
    };

    const account = await signInManhuabika(" reader@example.com ", "hunter2", transport);
    expect(account).toEqual({ email: "reader@example.com", name: "Reader" });
    expect(manhuabikaSession()).toEqual({ token: "issued-token", account });
    expect(calls.length).toBe(2);

    const saved = await Storage.getItem("zaobi.manhuabika.session");
    expect(saved).toContain("issued-token");
    expect(saved).toContain("Reader");
    expect(saved).not.toContain("hunter2");
  } finally {
    await clearManhuabikaSession();
  }
});

test("Manhuabika rejects bad credentials without touching a saved session", async () => {
  await saveManhuabikaSession("existing-token", { email: "reader@example.com", name: "Reader" });
  try {
    const transport: HttpTransport = {
      async fetch(req) {
        return jsonResponse(
          req.url,
          { code: 400, error: "1004", message: "invalid email or password" },
          400,
        );
      },
    };
    await expect(signInManhuabika("reader@example.com", "wrong", transport)).rejects.toMatchObject({
      code: SOURCE_INVALID_CREDENTIALS,
    });
    expect(manhuabikaSession()?.token).toBe("existing-token");
  } finally {
    await clearManhuabikaSession();
  }
});

test("Manhuabika clears an expired session when the API answers 401", async () => {
  await saveManhuabikaSession("expired-token", { email: "reader@example.com", name: "Reader" });
  try {
    const transport: HttpTransport = {
      async fetch(req) {
        return jsonResponse(req.url, { code: 401, message: "unauthorized" }, 401);
      },
    };
    const source = createManhuabikaSource(transport);
    await expect(source.discover("manga", "latest")).rejects.toMatchObject({
      code: SOURCE_LOGIN_REQUIRED,
    });
    expect(manhuabikaSession()).toBe(null);
  } finally {
    await clearManhuabikaSession();
  }
});

test("Manhuabika session storage restores valid tokens and ignores malformed entries", async () => {
  await clearManhuabikaSession();
  try {
    await Storage.setItem(
      "zaobi.manhuabika.session",
      JSON.stringify({ token: "saved-token", account: { email: "reader@example.com", name: "Reader" } }),
    );
    await loadManhuabikaSession();
    expect(manhuabikaSession()).toEqual({
      token: "saved-token",
      account: { email: "reader@example.com", name: "Reader" },
    });

    await Storage.setItem("zaobi.manhuabika.session", "{not json");
    await loadManhuabikaSession();
    expect(manhuabikaSession()).toBe(null);
  } finally {
    await clearManhuabikaSession();
  }
});
