import { expect, test } from "nsh/test";
import { Storage } from "nsh";
import {
  loadPixivSettings, pixivImageSite, pixivSearchSite, setPixivImageSite, setPixivSearchSite,
} from "./src/core/pixivSettings";
import { createPixivSource, rewritePixivImageUrl } from "./src/sources/illustration/pixiv";
import { createPixivNovelSource } from "./src/sources/novel/pixivNovel";
import type { HttpTransport } from "./src/sources/types";
import { NOVEL_CONTENT_EMPTY } from "./src/sources/types";

test("Pixiv restores only allowlisted settings independently", async () => {
  try {
    await Storage.setItem("zaobi.pixiv.image", "i.pixiv.nl");
    await Storage.setItem("zaobi.pixiv.search", "hibiapi.getloli.com.example.org");
    await loadPixivSettings();
    expect(pixivImageSite()).toBe("i.pixiv.nl");
    expect(pixivSearchSite()).toBe("official");
    await Storage.setItem("zaobi.pixiv.image", "i.pixiv.cat.example.org");
    await Storage.setItem("zaobi.pixiv.search", "hibiapi.getloli.com");
    await loadPixivSettings();
    expect(pixivImageSite()).toBe("official");
    expect(pixivSearchSite()).toBe("hibiapi.getloli.com");
  } finally {
    await setPixivSearchSite("official");
    await setPixivImageSite("official");
  }
});

test("Pixiv image sites remap saved covers without changing paths or unrelated hosts", async () => {
  const suffix = "/img-original/a.jpg?size=1&v=2#test";
  try {
    for (const host of ["i.pixiv.re", "i.pixiv.nl", "i.pixiv.cat"]) {
      await setPixivImageSite(host);
      expect(rewritePixivImageUrl(`https://i.pximg.net${suffix}`)).toBe(`https://${host}${suffix}`);
      expect(rewritePixivImageUrl(`https://i.pixiv.nl${suffix}`)).toBe(`https://${host}${suffix}`);
      const unrelated = "https://i.pixiv.cat.example.org/image.jpg";
      expect(rewritePixivImageUrl(unrelated)).toBe(unrelated);
    }
  } finally {
    await setPixivImageSite("official");
  }
  expect(rewritePixivImageUrl(`https://i.pixiv.nl${suffix}`)).toBe(`https://i.pximg.net${suffix}`);
});

test("Pixiv search sites route both sections and tag pagination independently of images", async () => {
  const requests: string[] = [];
  const record = {
    id: 42, title: "Landscape", user: { id: 7, name: "Author" }, tags: [{ name: "sky" }],
    image_urls: { medium: "https://i.pximg.net/cover.jpg" }, x_restrict: 0,
  };
  const transport: HttpTransport = {
    async fetch({ url, headers }) {
      requests.push(url);
      if (url.startsWith("https://www.pixiv.net/")) {
        return { url, headers: {}, status: 200, bodyText: '{"body":{},"contents":[]}' };
      }
      expect(headers?.Referer).toBe(undefined);
      expect(headers?.Cookie).toBe(undefined);
      const novel = url.includes("/search_novel?");
      return {
        url, status: 200, headers: {},
        bodyText: JSON.stringify({
          [novel ? "novels" : "illusts"]: [record, { ...record, id: 43, x_restrict: 1 }],
          next_url: novel ? null : "https://app-api.pixiv.net/v1/search/illust?offset=30",
        }),
      };
    },
  };
  const illustration = createPixivSource(transport);
  const novel = createPixivNovelSource(transport);
  try {
    await setPixivSearchSite("hibiapi.getloli.com");
    const first = await illustration.search("illustration", "sky & sea");
    expect(requests[0]).toBe("https://hibiapi.getloli.com/api/pixiv/search?word=sky%20%26%20sea&mode=partial_match_for_tags&order=date_desc&page=1");
    expect(first.items.map((item) => item.id)).toEqual(["pixiv:42", "pixiv:43"]);
    expect(first.items[0].coverUrl).toBe("https://i.pximg.net/cover.jpg");
    expect(first.items[0].authors[0].name).toBe("Author");
    await illustration.search("illustration", "sky & sea", first.nextCursor);
    expect(requests[1]).toBe(requests[0].replace("page=1", "page=2"));
    await setPixivImageSite("i.pixiv.re");
    const books = await novel.getTagWorks!("sky");
    expect(requests[2]).toBe("https://hibiapi.getloli.com/api/pixiv/search_novel?word=sky&mode=exact_match_for_tags&sort=date_desc&page=1");
    expect(books.items.map((item) => item.id)).toEqual(["pixiv-novel:42", "pixiv-novel:43"]);
    expect(books.items[0].coverUrl).toBe("https://i.pixiv.re/cover.jpg");
    expect(books.hasNext).toBe(false);
    await illustration.discover("illustration", "popular");
    expect(requests[3]).toContain("https://www.pixiv.net/ranking.php?");
    await setPixivSearchSite("official");
    await novel.search("novel", "sky");
    expect(requests[4]).toContain("https://www.pixiv.net/ajax/search/novels/sky?");
  } finally {
    await setPixivSearchSite("official");
    await setPixivImageSite("official");
  }
});

test("Hibi exact tag search keeps a full page of visible rated illustrations", async () => {
  const source = createPixivSource({
    async fetch({ url }) {
      expect(url).toBe("https://hibiapi.getloli.com/api/pixiv/search?word=R-18&mode=exact_match_for_tags&order=date_desc&page=1");
      const illusts = Array.from({ length: 30 }, (_, i) => ({
        id: i + 1, title: `Work ${i + 1}`, type: i < 27 ? "illust" : "manga",
        x_restrict: 1, visible: true, is_muted: false,
      }));
      return { url, status: 200, headers: {}, bodyText: JSON.stringify({ illusts, next_url: "next" }) };
    },
  });
  try {
    await setPixivSearchSite("hibiapi.getloli.com");
    const page = await source.getTagWorks!("R-18");
    expect(page.items.length).toBe(27);
    expect(page.nextCursor).toBe("2");
  } finally {
    await setPixivSearchSite("official");
  }
});

test("Pixiv search passes oldest order to official and Hibi without changing image settings", async () => {
  const requests: string[] = [];
  const transport: HttpTransport = {
    async fetch({ url }) {
      requests.push(url);
      if (url.startsWith("https://www.pixiv.net/")) {
        return {
          url, status: 200, headers: {},
          bodyText: JSON.stringify({ error: false, body: { illust: { data: [], total: 0 }, novel: { data: [], total: 0 } } }),
        };
      }
      return { url, status: 200, headers: {}, bodyText: JSON.stringify({ illusts: [], novels: [], next_url: null }) };
    },
  };
  const illustration = createPixivSource(transport);
  const novel = createPixivNovelSource(transport);
  try {
    await setPixivSearchSite("hibiapi.getloli.com");
    await illustration.search("illustration", "sky", undefined, "oldest");
    await novel.search("novel", "sky", undefined, "oldest");
    expect(requests[0]).toBe("https://hibiapi.getloli.com/api/pixiv/search?word=sky&mode=partial_match_for_tags&order=date_asc&page=1");
    expect(requests[1]).toBe("https://hibiapi.getloli.com/api/pixiv/search_novel?word=sky&mode=partial_match_for_tags&sort=date_asc&page=1");
    await setPixivSearchSite("official");
    await illustration.search("illustration", "sky", undefined, "oldest");
    await novel.search("novel", "sky", undefined, "oldest");
    expect(requests[2]).toContain("order=date&mode=all&p=1");
    expect(requests[3]).toContain("order=date&mode=all&p=1");
  } finally {
    await setPixivSearchSite("official");
  }
});

test("Pixiv novel browse follows the official ranking and newNovels order without local sorting", async () => {
  const items = [
    { id: "1", title: "Old ranking work", url: "https://i.pximg.net/1.jpg", userId: "7", userName: "A", createDate: "2020-01-01", xRestrict: 1 },
    { id: "2", title: "New work", url: "https://i.pximg.net/2.jpg", userId: "7", userName: "A", createDate: "2026-12-31", xRestrict: 0 },
    { id: "3", title: "Second ranking work", url: "https://i.pximg.net/3.jpg", userId: "7", userName: "A", createDate: "2021-01-01", xRestrict: 0 },
  ];
  const source = createPixivNovelSource({
    async fetch({ url }) {
      return {
        url, status: 200, headers: {},
        bodyText: JSON.stringify({
          error: false,
          body: {
            thumbnails: { novel: items },
            page: { ranking: { items: [{ id: "3" }, { id: "1" }] }, newNovels: ["2", "3"] },
          },
        }),
      };
    },
  });
  const ranking = await source.discover("novel", "daily");
  expect(ranking.items.map((item) => item.externalId)).toEqual(["3", "1"]);
  const newest = await source.discover("novel", "latest");
  expect(newest.items.map((item) => item.externalId)).toEqual(["2", "3"]);
  expect(newest.hasNext).toBe(false);
});

test("Hibi novel details, chapters and text follow the selected search site; blank text fails", async () => {
  let blank = false;
  const novelRecord = (id: number, title: string) => ({
    id, title, caption: "简介", image_urls: { medium: "https://i.pximg.net/cover.jpg" },
    create_date: "2026-12-30T12:00:00+09:00", tags: [{ name: "sky" }],
    user: { id: 7, name: "Author" },
  });
  const transport: HttpTransport = {
    async fetch({ url }) {
      expect(url.startsWith("https://hibiapi.getloli.com/")).toBe(true);
      if (url.includes("/novel_detail?id=101")) {
        return {
          url, status: 200, headers: {},
          bodyText: JSON.stringify({ novel: { ...novelRecord(101, "Selected chapter"), series: { id: 10, title: "Series" } } }),
        };
      }
      if (url.includes("/novel_series?id=10")) {
        return {
          url, status: 200, headers: {},
          bodyText: JSON.stringify({ novels: [novelRecord(100, "First"), novelRecord(101, "Second"), novelRecord(102, "Third")] }),
        };
      }
      if (url.includes("/webview_novel?id=101")) {
        return {
          url, status: 200, headers: {},
          bodyText: JSON.stringify({
            text: blank ? "" : "Hello [[rb:star > 星]]\n[uploadedimage:9]\n",
            images: blank ? {} : { "9": { urls: { "1200x1200": "https://i.pximg.net/story.jpg" } } },
          }),
        };
      }
      throw new Error(`unexpected URL: ${url}`);
    },
  };
  const source = createPixivNovelSource(transport);
  try {
    await setPixivSearchSite("hibiapi.getloli.com");
    await setPixivImageSite("i.pixiv.cat");
    const detail = await source.getDetail("101");
    expect(detail.item.title).toBe("Selected chapter");
    expect(detail.item.coverUrl).toBe("https://i.pixiv.cat/cover.jpg");
    expect(detail.chapters!.map((chapter) => chapter.externalId)).toEqual(["100", "101", "102"]);
    const blocks = await source.getNovelContent!("101");
    expect(blocks).toEqual([
      { type: "text", text: "Hello star" },
      { type: "image", url: "https://i.pixiv.cat/story.jpg", referer: "https://www.pixiv.net/" },
    ]);
    blank = true;
    let failure: unknown;
    try {
      await source.getNovelContent!("101");
    } catch (error) {
      failure = error;
    }
    expect(failure instanceof Error).toBe(true);
    expect((failure as Error & { code?: string }).code).toBe(NOVEL_CONTENT_EMPTY);
  } finally {
    await setPixivSearchSite("official");
    await setPixivImageSite("official");
  }
});
