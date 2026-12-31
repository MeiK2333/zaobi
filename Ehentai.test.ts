import { expect, test } from "nsh/test";
import {
  createEhentaiSource,
  parseEhentaiDirectId,
  parseEhentaiGalleryHtml,
  parseEhentaiGdata,
  parseEhentaiSearchHtml,
  parseEhentaiWorkId,
} from "./src/sources/manga/ehentai";
import { getSource } from "./src/sources/registry";
import type { HttpTransport } from "./src/sources/types";
import {
  ehentaiFrontHtml,
  ehentaiGalleryHtml,
  ehentaiGdataFixture,
  ehentaiSearchHtml,
} from "./test/ehentai.fixtures";

const FIXED_NOW = Date.parse("2026-12-31T18:00:00+08:00");

function jsonResponse(url: string, bodyText: string) {
  return { url, status: 200, headers: {}, bodyText };
}

function pageLink(hash: string, number: number): string {
  return `<a href="https://e-hentai.org/s/${hash}/4286553-${number}"><div title="Page ${number}"></div></a>`;
}

test("E-Hentai work ids accept gid-token, slash and gallery URLs", () => {
  for (const raw of [
    "4286553-7752f150d6",
    "4286553/7752f150d6",
    "https://e-hentai.org/g/4286553/7752f150d6/",
    "https://e-hentai.org/g/4286553/7752f150d6/?p=3",
    "https://exhentai.org/g/4286553/7752F150D6/",
  ]) {
    expect(parseEhentaiWorkId(raw)).toBe("4286553-7752f150d6");
  }
  for (const raw of [
    "",
    "4286553",
    "4286553-xyz",
    "4286553-7752f150d",
    "../4286553-7752f150d6",
    "https://e-hentai.org/s/7752f150d6/4286553-1",
  ]) {
    expect(() => parseEhentaiWorkId(raw)).toThrow();
  }
  expect(parseEhentaiDirectId("https://e-hentai.org/g/4286553/7752f150d6/")).toBe(
    "4286553-7752f150d6",
  );
  expect(parseEhentaiDirectId("4286553-7752f150d6")).toBe("4286553-7752f150d6");
  expect(parseEhentaiDirectId("4286553")).toBeUndefined();
});

test("E-Hentai search parsing reads rows, tags and the next cursor", () => {
  const parsed = parseEhentaiSearchHtml(ehentaiSearchHtml, FIXED_NOW);

  expect(parsed.items.length).toBe(2);
  expect(parsed.nextCursor).toBe("https://e-hentai.org/?f_search=x&next=42");
  expect(parsed.items[0].id).toBe("ehentai:4286553-7752f150d6");
  expect(parsed.items[0].title).toBe("Example & Gallery");
  expect(parsed.items[0].coverUrl).toBe("https://ehgt.org/w/1/thumb.webp");
  expect(parsed.items[0].coverReferer).toBe("https://e-hentai.org/");
  expect(parsed.items[0].authors).toEqual([{ id: "artist:tooop", name: "tooop" }]);
  expect(parsed.items[0].tags).toEqual([
    { id: "language:english", name: "english" },
    { id: "language:translated", name: "translated" },
  ]);
  expect(parsed.items[0].updatedAt).toBe(FIXED_NOW);
  expect(parsed.items[1].coverUrl).toBe("https://ehgt.org/w/2/thumb2.webp");
  expect(parsed.items[1].tags).toEqual([{ id: "parody:work", name: "work" }]);

  const front = parseEhentaiSearchHtml(ehentaiFrontHtml, FIXED_NOW);
  expect(front.items.length).toBe(1);
  expect(front.items[0].title).toBe("Front Page Gallery");
  expect(front.nextCursor).toBe("https://e-hentai.org/?next=4445443");
});

test("E-Hentai gallery pages filter other galleries and keep document order", () => {
  expect(parseEhentaiGalleryHtml(ehentaiGalleryHtml, "4286553")).toEqual([
    { number: 2, url: "https://e-hentai.org/s/aaaa/4286553-2" },
    { number: 1, url: "https://e-hentai.org/s/bbbb/4286553-1" },
  ]);
});

test("E-Hentai gdata becomes a single-chapter work with artists and tags", () => {
  const detail = parseEhentaiGdata(ehentaiGdataFixture, "4286553-7752f150d6", FIXED_NOW);

  expect(detail.item.id).toBe("ehentai:4286553-7752f150d6");
  expect(detail.item.title).toBe("Example Gallery");
  expect(detail.item.coverUrl).toBe("https://ehgt.org/w/1/cover.webp");
  expect(detail.item.coverReferer).toBe("https://e-hentai.org/");
  expect(detail.item.authors).toEqual([{ id: "artist:tooop", name: "tooop" }]);
  expect(detail.item.tags).toEqual([
    { id: "language:english", name: "english" },
    { id: "language:translated", name: "translated" },
  ]);
  expect(detail.item.updatedAt).toBe(1793153501 * 1000);
  expect(detail.chapters).toEqual([
    {
      id: "ehentai:4286553-7752f150d6:4286553-7752f150d6",
      mediaId: "ehentai:4286553-7752f150d6",
      externalId: "4286553-7752f150d6",
      index: 0,
      title: "Example Gallery",
      pageCount: 45,
    },
  ]);
  expect(() => parseEhentaiGdata({ gmetadata: [] }, "4286553-7752f150d6")).toThrow(/not found/);
  expect(getSource("ehentai")?.name).toBe("E-Hentai");
});

test("E-Hentai adapter posts gdata, pages galleries and follows search cursors", async () => {
  const requests: Array<{
    url: string;
    method: string;
    body: string;
    headers: Record<string, string>;
  }> = [];
  const transport: HttpTransport = {
    async fetch(req) {
      const method = req.method ?? "GET";
      requests.push({
        url: req.url,
        method,
        body: req.body ?? "",
        headers: req.headers ?? {},
      });
      if (method === "POST" && req.url === "https://api.e-hentai.org/api.php") {
        return jsonResponse(req.url, JSON.stringify(ehentaiGdataFixture));
      }
      if (req.url === "https://e-hentai.org/?f_search=hello%20world&inline_set=dm_l") {
        return jsonResponse(req.url, ehentaiSearchHtml);
      }
      if (req.url === "https://e-hentai.org/?f_search=x&next=42") {
        return jsonResponse(req.url, ehentaiSearchHtml);
      }
      if (req.url === "https://e-hentai.org/") {
        return jsonResponse(req.url, ehentaiFrontHtml);
      }
      if (req.url === "https://e-hentai.org/?next=4445443") {
        return jsonResponse(req.url, ehentaiFrontHtml);
      }
      if (req.url.startsWith("https://e-hentai.org/g/4286553/7752f150d6/")) {
        const page = /[?&]p=(\d+)/.exec(req.url)?.[1] ?? "0";
        if (page === "0") {
          return jsonResponse(req.url, `<div id="gdt">${pageLink("aaaa", 2)}${pageLink("bbbb", 1)}<a href="https://e-hentai.org/s/cccc/9999-1"></a></div>`);
        }
        if (page === "1") {
          return jsonResponse(req.url, `<div id="gdt">${pageLink("dddd", 22)}${pageLink("eeee", 21)}${pageLink("aaaa", 2)}</div>`);
        }
        if (page === "2") {
          return jsonResponse(req.url, `<div id="gdt">${pageLink("ffff", 45)}</div>`);
        }
      }
      return { url: req.url, status: 404, headers: {}, bodyText: "" };
    },
  };
  const source = createEhentaiSource(transport);

  const detail = await source.getDetail("https://e-hentai.org/g/4286553/7752f150d6/");
  const pages = await source.getMangaPages?.("4286553-7752f150d6");
  const first = await source.search("manga", "hello world");
  const second = await source.search("manga", "hello world", first.nextCursor);
  const direct = await source.search("manga", "https://e-hentai.org/g/4286553/7752f150d6/");
  const front = await source.discover("manga", "latest");
  const older = await source.discover("manga", "latest", front.nextCursor);

  expect(detail.item.id).toBe("ehentai:4286553-7752f150d6");
  expect(detail.chapters?.[0].pageCount).toBe(45);
  expect(pages?.map((page) => page.url)).toEqual([
    "https://e-hentai.org/s/bbbb/4286553-1",
    "https://e-hentai.org/s/aaaa/4286553-2",
    "https://e-hentai.org/s/eeee/4286553-21",
    "https://e-hentai.org/s/dddd/4286553-22",
    "https://e-hentai.org/s/ffff/4286553-45",
  ]);
  expect(pages?.every((page) => page.referer === "https://e-hentai.org/")).toBe(true);
  expect(first.nextCursor).toBe("https://e-hentai.org/?f_search=x&next=42");
  expect(second.items.length).toBe(2);
  expect(direct.items[0].id).toBe("ehentai:4286553-7752f150d6");
  expect(direct.hasNext).toBe(false);
  expect(front.items[0].title).toBe("Front Page Gallery");
  expect(front.nextCursor).toBe("https://e-hentai.org/?next=4445443");
  expect(older.hasNext).toBe(true);

  const gdataRequest = requests.find((request) => request.method === "POST");
  expect(gdataRequest).toBeTruthy();
  expect(JSON.parse(gdataRequest?.body ?? "{}")).toEqual({
    method: "gdata",
    gidlist: [[4286553, "7752f150d6"]],
    namespace: 1,
  });
  expect(gdataRequest?.headers["Content-Type"]).toBe("application/json");
  expect(gdataRequest?.headers.Referer).toBe("https://e-hentai.org/");

  expect(
    requests
      .filter((request) => request.url.startsWith("https://e-hentai.org/g/4286553/7752f150d6/"))
      .map((request) => request.url),
  ).toEqual([
    "https://e-hentai.org/g/4286553/7752f150d6/",
    "https://e-hentai.org/g/4286553/7752f150d6/?p=1",
    "https://e-hentai.org/g/4286553/7752f150d6/?p=2",
  ]);
  expect(
    requests
      .filter((request) => request.url.startsWith("https://e-hentai.org/?f_search="))
      .map((request) => request.url),
  ).toEqual([
    "https://e-hentai.org/?f_search=hello%20world&inline_set=dm_l",
    "https://e-hentai.org/?f_search=x&next=42",
  ]);
});
