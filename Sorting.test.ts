import { expect, test } from "nsh/test";
import { createJmSource } from "./src/sources/manga/jm";
import { createMangaCopySource } from "./src/sources/manga/mangacopy";
import { createManhuaguiSource } from "./src/sources/manga/manhuagui";
import { createBanshanrenSource } from "./src/sources/novel/banshanren";
import type { HttpTransport } from "./src/sources/types";

function response(url: string, bodyText: string) {
  return { url, status: 200, headers: {}, bodyText };
}

test("Each source declares only real browse tabs and search orders", () => {
  const emptyHttp: HttpTransport = { async fetch(req) { return response(req.url, ""); } };
  const emptyJm = { async apiGet() { return "{}"; } };
  const sources = [
    createMangaCopySource(emptyHttp),
    createManhuaguiSource(emptyHttp),
    createJmSource(emptyJm),
    createBanshanrenSource(emptyHttp),
  ];
  expect(sources.map((source) => [source.browseTabs, source.searchOrders ?? []])).toEqual([
    [["popular", "updated"], []],
    [["daily", "weekly"], ["latest", "popular"]],
    [["popular", "updated"], ["latest", "popular"]],
    [["recommended", "updated"], ["relevance", "updated", "views", "favorites", "length"]],
  ]);
});

test("Manhuagui forwarding search orders preserves the sort across pages", async () => {
  const requested: string[] = [];
  const source = createManhuaguiSource({
    async fetch(req) {
      requested.push(req.url);
      return response(req.url, "");
    },
  });
  await source.search("manga", "火", undefined, "popular");
  await source.search("manga", "火", "2", "popular");
  await source.search("manga", "火", "2", "latest");
  expect(requested).toEqual([
    "https://www.manhuagui.com/s/%E7%81%AB_o1.html",
    "https://www.manhuagui.com/s/%E7%81%AB_o1_p2.html",
    "https://www.manhuagui.com/s/%E7%81%AB_p2.html",
  ]);
});

test("JM uses separate categories and forwards search sort without losing pagination", async () => {
  const requested: string[] = [];
  const source = createJmSource({
    async apiGet(path) {
      requested.push(path);
      return "{}";
    },
  });
  await source.discover("manga", "popular");
  await source.discover("manga", "updated");
  await source.search("manga", "abc", undefined, "popular");
  await source.search("manga", "abc", "2", "latest");
  expect(requested).toEqual([
    "/categories/filter?page=1&o=mv&c=0",
    "/categories/filter?page=1&o=mr&c=0",
    "/search?main_tag=0&search_query=abc&page=1&o=mv&t=a",
    "/search?main_tag=0&search_query=abc&page=2&o=mr&t=a",
  ]);
});

test("Banshanren browse sorts and search orders stay independent", async () => {
  const requested: string[] = [];
  const source = createBanshanrenSource({
    async fetch(req) {
      requested.push(req.url);
      return response(req.url, "");
    },
  });
  await source.discover("novel", "recommended");
  await source.discover("novel", "updated");
  await source.search("novel", "山", undefined, "relevance");
  await source.search("novel", "山", undefined, "updated");
  await source.search("novel", "山", "2", "views");
  await source.search("novel", "山", "2", "favorites");
  await source.search("novel", "山", "2", "length");
  expect(requested).toEqual([
    "https://www.banshanren.com/all/0-0-0-0-0-0-5-1/",
    "https://www.banshanren.com/all/0-0-0-0-0-0-2-1/",
    "https://www.banshanren.com/search/index?keyword=%E5%B1%B1&page=1",
    "https://www.banshanren.com/search/index?keyword=%E5%B1%B1&sort=2&page=1",
    "https://www.banshanren.com/search/index?keyword=%E5%B1%B1&sort=3&page=2",
    "https://www.banshanren.com/search/index?keyword=%E5%B1%B1&sort=4&page=2",
    "https://www.banshanren.com/search/index?keyword=%E5%B1%B1&sort=6&page=2",
  ]);
});

test("MangaCopy keeps its fixed search order and real browse sorts", async () => {
  const requested: string[] = [];
  const source = createMangaCopySource({
    async fetch(req) {
      requested.push(req.url);
      return response(req.url, JSON.stringify({ code: 200, results: { list: [], total: 0 } }));
    },
  });
  await source.discover("manga", "popular");
  await source.discover("manga", "updated");
  await source.search("manga", "abc", undefined, "popular");
  expect(requested[0]).toContain("ordering=-popular");
  expect(requested[1]).toContain("ordering=-datetime_updated");
  expect(requested[2]).not.toContain("ordering=");
});
