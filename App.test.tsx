import { expect, type LayoutTreeNode, open, test } from "nsh/test";
import { Db, Downloads, Ech, Http, ImageCache } from "zaobi-native";
import { formatBytes } from "./src/core/format";
import { createPixivSource, rewritePixivImageUrl } from "./src/sources/illustration/pixiv";
import { createJmSource, normalizeJmId } from "./src/sources/manga/jm";
import { createMangaCopySource } from "./src/sources/manga/mangacopy";
import { createManhuaguiSource } from "./src/sources/manga/manhuagui";
import { createBanshanrenSource } from "./src/sources/novel/banshanren";
import { createPixivNovelSource } from "./src/sources/novel/pixivNovel";
import type { HttpTransport } from "./src/sources/types";
import { listSites } from "./src/sites/registry";

function findLayoutNode(nodes: LayoutTreeNode[], testID: string): LayoutTreeNode | null {
  for (const node of nodes) {
    if (node.testID === testID) return node;
    const nested = findLayoutNode(node.children, testID);
    if (nested) return nested;
  }
  return null;
}

function layoutNodeContainsImage(node: LayoutTreeNode): boolean {
  return node.type === "image" || node.children.some(layoutNodeContainsImage);
}

function collectSiteNodes(nodes: LayoutTreeNode[]): LayoutTreeNode[] {
  const result: LayoutTreeNode[] = [];
  for (const node of nodes) {
    if (node.testID?.startsWith("site-")) result.push(node);
    result.push(...collectSiteNodes(node.children));
  }
  return result;
}

const ZH_STAGES = [
  "正在初始化…",
  "正在连接初始服务器…",
  "正在获取加密配置…",
  "正在测试加密连接…",
];

const EN_STAGES = [
  "Initializing…",
  "Connecting to bootstrap server…",
  "Fetching encryption config…",
  "Testing encrypted connection…",
];

for (const colorScheme of ["light", "dark"] as const) {
  test(`4-stage ECH startup then main screen (${colorScheme})`, async () => {
    const app = await open("./test/startup.fixture.tsx", {
      clock: {},
      colorScheme,
      width: 1024,
      height: 768,
      locale: "zh-CN",
      storage: { scenario: "success" },
    });
    const ring = app.layout("id:startup-ring")!;
    expect(ring.width).toBeGreaterThan(0);
    expect(ring.height).toBe(ring.width);

    for (const [index, label] of ZH_STAGES.entries()) {
      expect(app.texts()).toContain(`${index * 25}%`);
      expect(app.texts()).toContain(label);
      await app.clock!.runFor(600);
    }

    expect(app.texts()).toContain("100%");
    await app.clock!.runFor(320);
    expect(app.texts()).toContain("混合模式");
    expect(app.storage()["zaobi.networkMode"]).toBe("partial");
    expect(app.texts()).toContain("首页");
    expect(app.texts()).toContain("书架");
    expect(app.texts()).toContain("历史");
    expect(app.texts()).toContain("设置");

    await app.press("id:nav-library");
    expect(app.texts()).toContain("全部");
    if (app.texts().includes("书架为空")) {
      await app.press("id:library-go-discover");
    } else {
      await app.press("id:nav-discover");
    }
    expect(app.texts()).toContain("拷贝漫画");
    expect(app.texts()).toContain("Pixiv");

    await app.press("id:nav-history");
    expect(app.texts()).toContain("历史");

    await app.press("id:nav-settings");
    expect(app.texts()).toContain("网络连接");
    expect(app.texts()).toContain("严格模式");
    expect(app.texts()).toContain("混合模式");
    expect(app.texts()).toContain("直连");
    await app.press("id:settings-mode-partial");
    expect(app.texts()).toContain("加密受支持的连接，但部分不受支持的连接可能被阻断");
    await app.press("id:settings-mode-strict");
    expect(app.storage()["zaobi.networkMode"]).toBe("ech");
    expect(app.texts()).toContain("你的运营商将无法看到你访问的站点，但部分不支持的站点将会无法访问");
    expect(app.texts()).toContain("同站点请求并发上限");
    const initialConcurrency = await Http.getMaxConcurrentPerSite();
    const targetConcurrency = initialConcurrency === 8 ? 5 : 8;
    await app.press("id:settings-site-concurrency");
    await app.press(`role:option[${targetConcurrency}]`);
    expect(await Http.getMaxConcurrentPerSite()).toBe(targetConcurrency);
    await app.press("id:settings-site-concurrency");
    await app.press(`role:option[${initialConcurrency}]`);
    expect(await Http.getMaxConcurrentPerSite()).toBe(initialConcurrency);
    expect(app.texts()).toContain("离线下载");
    expect(app.texts()).toContain("数据备份与恢复");
    expect(app.texts()).toContain("本地缓存");
    const cacheLimitButton = app.layout("id:settings-cache-limit-open")!;
    const refreshCacheButton = app.layout("id:settings-refresh-cache")!;
    const deleteCacheButton = app.layout("id:settings-clear-cache")!;
    expect(Math.abs(cacheLimitButton.y - refreshCacheButton.y)).toBeLessThan(2);
    expect(Math.abs(refreshCacheButton.y - deleteCacheButton.y)).toBeLessThan(2);
    await app.press("id:settings-cache-limit-open");
    expect(app.texts()).toContain("当前上限");
    expect(app.texts()).toContain("256M");
    expect(app.texts()).toContain("512M");
    expect(app.texts()).toContain("1G");
    expect(app.texts()).toContain("8G");
    expect(app.layout("id:settings-cache-limit-slider")).not.toBeNull();
    await app.press("取消");
    const cacheBeforeDelete = await ImageCache.stats();
    await app.press("id:settings-clear-cache");
    expect(app.texts()).toContain("删除本地缓存？");
    expect(app.layout("id:settings-clear-confirm")).not.toBeNull();
    await app.press("取消");
    expect((await ImageCache.stats()).entryCount).toBe(cacheBeforeDelete.entryCount);
    await app.press("id:settings-backup-import-text");
    expect(app.texts()).toContain("导入 JSON 备份");
    await app.press("取消");
    await app.press("id:open-gallery");
    expect(app.texts()).toContain("凿壁设计系统评审页");
    await app.press("id:gallery-close");
    expect(app.texts()).toContain("网络连接");
  });
}

test("4-stage ECH startup renders in English for en-US locale", async () => {
  const app = await open("./test/startup.fixture.tsx", {
    clock: {},
    width: 1024,
    height: 768,
    locale: "en-US",
    storage: { scenario: "success" },
  });

  for (const [index, label] of EN_STAGES.entries()) {
    expect(app.texts()).toContain(`${index * 25}%`);
    expect(app.texts()).toContain(label);
    await app.clock!.runFor(600);
  }

  expect(app.texts()).toContain("100%");
  await app.clock!.runFor(320);
  expect(app.texts()).toContain("Mixed mode");
  expect(app.texts()).toContain("Home");
});

test("startup failure shows error and recovers on retry", async () => {
  const app = await open("./test/startup.fixture.tsx", {
    clock: {},
    width: 1024,
    height: 768,
    locale: "zh-CN",
    storage: { scenario: "fail-then-retry", "zaobi.networkMode": "ech" },
  });

  await app.clock!.runFor(1200);
  expect(app.texts()).toContain("25%");
  expect(app.texts()).toContain("无法连接初始服务器");
  expect(app.texts()).toContain("重试");
  expect(app.texts()).toContain("跳过");

  await app.press("id:startup-retry");
  await app.clock!.runFor(2400);
  expect(app.texts()).toContain("100%");
  await app.clock!.runFor(320);
  expect(app.texts()).toContain("严格模式");
});

test("startup failure allows skipping to direct mode", async () => {
  const app = await open("./test/startup.fixture.tsx", {
    clock: {},
    width: 1024,
    height: 768,
    locale: "zh-CN",
    storage: { scenario: "fail-then-skip" },
  });

  await app.clock!.runFor(1800);
  expect(app.texts()).toContain("获取加密配置超时");

  await app.press("id:startup-skip");
  await app.clock!.runFor(50);
  expect(app.texts()).toContain("100%");
  await app.clock!.runFor(320);
  expect(app.texts()).toContain("直连");
  expect(app.storage()["zaobi.networkMode"]).toBe("direct");

  const reopened = await open("./test/startup.fixture.tsx", {
    clock: {},
    width: 1024,
    height: 768,
    locale: "zh-CN",
    storage: app.storage(),
  });
  await reopened.clock!.runFor(370);
  expect(reopened.texts()).toContain("直连");
});

test("fast backend stages still respect minimum display time per step", async () => {
  const app = await open("./test/startup.fixture.tsx", {
    clock: {},
    width: 1024,
    height: 768,
    locale: "zh-CN",
    storage: { scenario: "instant", "zaobi.networkMode": "invalid" },
  });

  for (const [index, label] of ZH_STAGES.entries()) {
    expect(app.texts()).toContain(`${index * 25}%`);
    expect(app.texts()).toContain(label);
    await app.clock!.runFor(320);
  }

  expect(app.texts()).toContain("100%");
  await app.clock!.runFor(320);
  expect(app.texts()).toContain("混合模式");
});

test("narrow viewport renders compact bottom navigation shell", async () => {
  const app = await open("./test/startup.fixture.tsx", {
    clock: {},
    width: 390,
    height: 844,
    locale: "zh-CN",
    storage: { scenario: "instant" },
  });
  await app.clock!.runFor(1600);
  expect(app.texts()).toContain("首页");
  expect(app.texts()).toContain("书架");
  await app.press("id:nav-settings");
  expect(app.texts()).toContain("网络连接");
});

for (const colorScheme of ["light", "dark"] as const) {
  test(`UI gallery renders core controls and live locale switching (${colorScheme})`, async () => {
    const app = await open("./test/gallery.fixture.tsx", {
      colorScheme,
      locale: "zh-CN",
    });
    expect(app.texts()).toContain("UI 组件库");
    expect(app.texts()).toContain("主操作");
    expect(app.texts()).toContain("自动预加载下一话");

    await app.press("id:gallery-checkbox");
    await app.press("id:gallery-switch");
    await app.press("id:gallery-tab-library");

    // Live switch to English
    await app.press("id:gallery-lang-en");
    expect(app.texts()).toContain("UI gallery");
    expect(app.texts()).toContain("Primary action");

    // Live switch appearance
    await app.press("id:gallery-theme-dark");
    await app.press("id:gallery-theme-light");
    await app.press("id:gallery-theme-system");

    await app.press("id:gallery-open-dialog");
    expect(app.texts()).toContain("Clear image cache?");
    await app.press("id:gallery-dialog-confirm");
  });
}

test("follows Android-style zh-Hans-CN system locale", async () => {
  const app = await open("./test/gallery.fixture.tsx", {
    locale: "zh-Hans-CN",
    localeSettings: { languages: ["zh-Hans-CN", "en-US"] },
  });
  expect(app.texts()).toContain("UI 组件库");
  expect(app.texts()).toContain("跟随系统");
});

for (const viewport of [
  { label: "mobile", width: 390, height: 844 },
  { label: "desktop", width: 1024, height: 768 },
] as const) {
  test(`Dialog is centered horizontally and vertically (${viewport.label})`, async () => {
    const app = await open("./test/gallery.fixture.tsx", {
      width: viewport.width,
      height: viewport.height,
      locale: "zh-Hans-CN",
    });
    await app.press("id:gallery-open-dialog");
    const descBox = app.layout("将释放本地缓存目录中的所有预览图，离线下载的章节不受影响。")!;
    const confirmBox = app.layout("id:gallery-dialog-confirm")!;
    expect(descBox).not.toBeNull();
    expect(confirmBox).not.toBeNull();
    expect(descBox.x).toBeGreaterThan(10);
    expect(descBox.y).toBeGreaterThan(viewport.height * 0.3);
    expect(confirmBox.y + confirmBox.height).toBeLessThan(viewport.height * 0.7);
    const centerX = descBox.x + descBox.width / 2;
    expect(Math.abs(centerX - viewport.width / 2)).toBeLessThanOrEqual(2);
  });
}

test("native Ech bridge switches between strict, partial, and direct modes", async () => {
  const partial = await Ech.setMode("partial");
  expect(partial.mode).toBe("partial");
  const strict = await Ech.setMode("ech");
  expect(strict.mode).toBe("ech");
  await Ech.useDirect();
  const status = await Ech.getStatus();
  expect(status.mode).toBe("direct");
  expect(status.ready).toBe(true);
  expect(status.cfCidrCount).toBe(0);
  expect(status.expiresAt).toBe(null);
});

test("native ImageCache bridge reports stats", async () => {
  const before = await ImageCache.stats();
  expect(before.cacheDir.length).toBeGreaterThan(0);
  expect(before.entryCount).toBeGreaterThanOrEqual(0);
  expect(before.totalBytes).toBeGreaterThanOrEqual(0);
  expect(before.maxBytes).toBeGreaterThan(0);
  const after = await ImageCache.stats();
  expect(after.cacheDir).toBe(before.cacheDir);
  expect(after.entryCount).toBe(before.entryCount);
  expect(await ImageCache.setLimit({ maxBytes: before.maxBytes })).toBe(before.maxBytes);
  expect((await ImageCache.stats()).maxBytes).toBe(before.maxBytes);
  // Never clear here: nsh test shares the native default cache with the running app.
  // Clear/eviction is covered against temporary directories by the Rust cache tests.
});

test("formatBytes picks a readable unit for the current value", () => {
  expect(formatBytes(0)).toBe("0 B");
  expect(formatBytes(-1)).toBe("0 B");
  expect(formatBytes(Number.NaN)).toBe("0 B");
  expect(formatBytes(512)).toBe("512 B");
  expect(formatBytes(1023)).toBe("1023 B");
  expect(formatBytes(1024)).toBe("1 KB");
  expect(formatBytes(1536)).toBe("1.5 KB");
  expect(formatBytes(1024 * 1024)).toBe("1 MB");
  expect(formatBytes(5.5 * 1024 * 1024)).toBe("5.5 MB");
  expect(formatBytes(1024 ** 3)).toBe("1 GB");
  expect(formatBytes(1024 ** 4)).toBe("1 TB");
  // Rounding near a unit boundary promotes to the next unit.
  expect(formatBytes(1024 * 1024 - 1)).toBe("1 MB");
});

test("native Db and Downloads bridges persist library, history, settings, and backup", async () => {
  const mediaId = `test-source:item-${Date.now()}`;
  const mediaJson = JSON.stringify({
    id: mediaId,
    sourceId: "test-source",
    externalId: "item-1",
    kind: "manga",
    title: "SQLite Bridge Test",
    coverUrl: "https://example.test/cover.png",
    authors: [{ name: "Tester" }],
    tags: [],
    updatedAt: Date.now(),
  });

  await Db.upsertMedia(mediaJson);
  expect(await Db.getMedia(mediaId)).toBe(mediaJson);

  await Db.addToLibrary(mediaId, "default");
  expect(await Db.isInLibrary(mediaId)).toBe(true);
  const lib = await Db.listLibrary("manga");
  expect(lib.some((row) => row.mediaId === mediaId)).toBe(true);

  await Db.saveHistory({
    mediaId,
    chapterId: `${mediaId}:ch1`,
    chapterTitle: "Ch. 1",
    positionJson: JSON.stringify({ kind: "manga", page: 2, total: 12 }),
    lastReadAt: Date.now(),
  });
  const history = await Db.listHistory("manga", 20);
  expect(history.some((row) => row.mediaId === mediaId)).toBe(true);

  await Db.setSetting("test_key", JSON.stringify({ ok: true }));
  expect(await Db.getSetting("test_key")).toBe(JSON.stringify({ ok: true }));

  const backup = await Db.exportBackupJson();
  const imported = await Db.importBackupJson(backup);
  expect(imported.mediaCount).toBeGreaterThanOrEqual(1);

  const taskId = `dl-${Date.now()}`;
  const task = await Downloads.enqueue({
    id: taskId,
    mediaId,
    kind: "manga",
    title: "Ch. 1",
    assets: [],
  });
  expect(task.status).toBe("completed");
  await Downloads.remove(taskId);

  // Clean up test entries
  await Db.removeFromLibrary(mediaId);
  await Db.removeHistory(mediaId);
  expect(await Db.isInLibrary(mediaId)).toBe(false);
});

for (const colorScheme of ["light", "dark"] as const) {
  test(`Spike page exercises cache, virtualized list, and zoom/paging (${colorScheme})`, async () => {
    const app = await open("./test/spike.fixture.tsx", {
      colorScheme,
      locale: "zh-CN",
    });

    expect(app.texts()).toContain("Phase 0 技术验证");
    expect(app.texts()).toContain("磁盘缓存统计");

    // S3: Switch to virtualized 60-item list and toggle column count
    await app.press("id:spike-tab-list");
    expect(app.texts()).toContain("单列条漫");
    expect(app.texts()).toContain("测试页 #1");
    await app.press("id:spike-list-col-2");
    expect(app.texts()).toContain("测试页 #1");

    // S4: Switch to zoom & paging and verify zoom locks paging
    await app.press("id:spike-tab-zoom");
    expect(app.texts()).toContain("第 1 / 4 页 · 缩放 1.0×");
    await app.press("id:spike-zoom-next");
    expect(app.texts()).toContain("第 2 / 4 页 · 缩放 1.0×");

    await app.press("id:spike-zoom-2x");
    expect(app.texts()).toContain("第 2 / 4 页 · 缩放 2.0×");
    // Paging button is disabled while zoomed in
    let disabledError: string | null = null;
    try {
      await app.press("id:spike-zoom-next");
    } catch (err) {
      disabledError = err instanceof Error ? err.message : String(err);
    }
    expect(disabledError).toContain("disabled");

    await app.press("id:spike-zoom-1x");
    await app.press("id:spike-zoom-prev");
    expect(app.texts()).toContain("第 1 / 4 页 · 缩放 1.0×");
  });
}

test("MangaCopy and Pixiv source adapters parse responses via injected transport", async () => {
  const mockTransport: HttpTransport = {
    async fetch(req) {
      if (req.url.includes("api.copy5000.com/api/v3/comics?")) {
        return {
          status: 200,
          url: req.url,
          headers: {},
          bodyText: JSON.stringify({
            code: 200,
            results: {
              total: 1,
              limit: 24,
              offset: 0,
              list: [
                {
                  name: "测试拷贝漫画",
                  path_word: "ceshi-manhua",
                  cover: "https://hi77-overseas.mangafuna.xyz/cover.jpg",
                  author: [{ name: "作者甲", path_word: "zuozhe-jia" }],
                  theme: [{ name: "冒险", path_word: "maoxian" }],
                  status: { value: 0 },
                },
              ],
            },
          }),
        };
      }
      if (req.url.includes("www.copy5000.com/comic/ceshi-manhua/chapter/ch-uuid")) {
        // Real AES-128-CBC ciphertext for `[{"url":"https://cdn.mangacopy.com/p1.c800x.webp"}]`
        // encrypted with key "0p0zzpvv.nmn.oop" and IV "0123456789abcdef".
        return {
          status: 200,
          url: req.url,
          headers: {},
          bodyText: `<script>var cct = '0p0zzpvv.nmn.oop'; var contentKey = '0123456789abcdef1c3fb04fd364e5d6c9396e20f87fb6cc5112389333a0fd5b1bae8543dd657e5af53b25a1f04488f7cceebd237243f05cc162e846f8e13d26a3d436d495c3327e';</script>`,
        };
      }
      if (req.url.includes("www.pixiv.net/ranking.php")) {
        return {
          status: 200,
          url: req.url,
          headers: {},
          bodyText: JSON.stringify({
            contents: [
              {
                illust_id: 123456,
                title: "星空の風景",
                url: "https://i.pximg.net/c/240x480/img-master/img/2026/01/01/123456_p0_master1200.jpg",
                user_id: 999,
                user_name: "Sample Artist",
                tags: ["風景", "星空"],
              },
            ],
            next: 2,
          }),
        };
      }
      if (req.url.includes("www.pixiv.net/ajax/illust/123456?")) {
        return {
          status: 200,
          url: req.url,
          headers: {},
          bodyText: JSON.stringify({
            error: false,
            body: {
              illustId: "123456",
              illustTitle: "星空の風景",
              illustComment: "描述<br>第二行",
              userId: "999",
              userName: "Sample Artist",
              urls: {
                small: "https://i.pximg.net/img-master/123456_small.jpg",
                regular: "https://i.pximg.net/img-master/123456_p0_master1200.jpg",
                original: "https://i.pximg.net/img-original/123456_p0.png",
              },
              tags: { tags: [{ tag: "風景" }] },
            },
          }),
        };
      }
      if (req.url.includes("www.pixiv.net/ajax/illust/123456/pages?")) {
        return {
          status: 200,
          url: req.url,
          headers: {},
          bodyText: JSON.stringify({
            error: false,
            body: [
              {
                urls: {
                  small: "https://i.pximg.net/img-master/123456_small.jpg",
                  regular: "https://i.pximg.net/img-master/123456_p0_master1200.jpg",
                  original: "https://i.pximg.net/img-original/123456_p0.png",
                },
                width: 1920,
                height: 1080,
              },
            ],
          }),
        };
      }
      throw new Error(`unexpected URL: ${req.url}`);
    },
  };

  expect(
    rewritePixivImageUrl("https://i.pximg.net/img-original/img/2026/a.png"),
  ).toBe("https://i.pximg.net/img-original/img/2026/a.png");

  const mangaCopy = createMangaCopySource(mockTransport);
  const mangaPage = await mangaCopy.discover("manga", "popular");
  expect(mangaPage.items.length).toBe(1);
  expect(mangaPage.items[0].id).toBe("mangacopy:ceshi-manhua");
  expect(mangaPage.items[0].title).toBe("测试拷贝漫画");
  expect(mangaPage.items[0].coverReferer).toBe("https://www.copy5000.com/");
  const pages = await mangaCopy.getMangaPages!("ceshi-manhua/ch-uuid");
  expect(pages.length).toBe(1);
  expect(pages[0].url).toBe("https://cdn.mangacopy.com/p1.c800x.webp");
  expect(pages[0].originalUrl).toBe("https://cdn.mangacopy.com/p1.c1500x.webp");

  const pixiv = createPixivSource(mockTransport);
  const illustPage = await pixiv.discover("illustration", "popular");
  expect(illustPage.items.length).toBe(1);
  expect(illustPage.items[0].id).toBe("pixiv:123456");
  expect(illustPage.items[0].coverUrl).toBe(
    "https://i.pximg.net/c/240x480/img-master/img/2026/01/01/123456_p0_master1200.jpg",
  );
  const detail = await pixiv.getDetail("123456");
  expect(detail.images!.length).toBe(1);
  expect(detail.images![0].url).toBe("https://i.pximg.net/img-master/123456_p0_master1200.jpg");
  expect(detail.images![0].originalUrl).toBe("https://i.pximg.net/img-original/123456_p0.png");
});

test("MangaReader floats controls over the strip without changing its position", async () => {
  const app = await open("./test/readers.fixture.tsx", {
    platform: "ios", width: 390, height: 844, locale: "zh-CN", clock: {},
  });
  const strip = "id:manga-webtoon-list";
  await app.scroll(strip, 300);
  const before = app.layout("id:manga-strip-0")!;
  await app.press(strip, { position: { x: 18, y: 400 } });
  await app.clock!.runFor(260);
  expect(app.texts()).toContain("Demo Manga");
  const after = app.layout("id:manga-strip-0")!;
  expect(after.y).toBe(before.y);
  expect(after.width).toBe(before.width);
  await app.drag(strip, { y: -200 });
  expect(app.texts()).not.toContain("Demo Manga");
  await app.keyboard.press("m");
  await app.press("role:button[返回]");
  await Db.removeHistory("mangadex:demo-1");
});

test("MangaReader crosses chapters both ways and retries at the failed chapter", async () => {
  const app = await open("./test/readers.fixture.tsx", {
    platform: "android", width: 390, height: 844, locale: "zh-CN", clock: {},
  });
  await app.keyboard.press("m");
  await app.press("role:button[设置]");
  await app.press("id:manga-mode-single");
  await app.press("role:button[完成]");
  await app.press("role:button[下一章]");
  await app.keyboard.press("ArrowLeft");
  await app.keyboard.press("m");
  expect(app.texts()).toContain("4 / 4");
  await app.press("role:button[下一页]");
  await app.keyboard.press("m");
  expect(app.texts()).toContain("1 / 2");
  await app.press("role:button[下一章]");
  await app.press("role:button[重试]");
  await app.keyboard.press("m");
  expect(app.texts()).toContain("1 / 1");
  await app.press("role:button[返回]");
  await Db.removeHistory("mangadex:demo-1");
});

test("MangaReader and IllustrationViewer support mode switching and navigation", async () => {
  const app = await open("./test/readers.fixture.tsx", {
    width: 1024,
    height: 768,
    locale: "zh-CN",
    clock: {},
  });

  expect(app.texts()).not.toContain("Demo Manga");
  await app.keyboard.press("m");
  expect(app.texts()).toContain("Demo Manga");
  expect(app.texts()).toContain("1 / 4");

  await app.press("id:manga-settings");
  await app.press("id:manga-mode-single");
  await app.press("id:manga-settings-done");
  await app.press("id:manga-next-page");
  expect(app.texts()).not.toContain("Demo Manga");
  await app.keyboard.press("m");
  expect(app.texts()).toContain("2 / 4");

  await app.press("id:manga-settings");
  await app.press("id:manga-mode-double");
  await app.press("id:manga-settings-done");
  await app.keyboard.press("ArrowRight");
  await app.keyboard.press("m");
  expect(app.texts()).toContain("3 / 4");
  await app.press("id:manga-prev-page");
  await app.keyboard.press("m");
  expect(app.texts()).toContain("1 / 4");

  // Switch fixture to IllustrationViewer via Back button (starts immersive)
  await app.press("id:manga-reader-back");
  expect(app.texts()).not.toContain("Demo Illustration");
  await app.keyboard.press("m");
  expect(app.texts()).toContain("Demo Illustration");
  expect(app.texts()).toContain("1 / 2");
  await app.press("id:illustration-next");
  expect(app.texts()).toContain("2 / 2");
  await app.press("id:illustration-toggle-original");
  expect(app.texts()).toContain("原图模式");

  // Switch fixture to NovelReader via Back button (starts immersive)
  await app.press("id:illustration-viewer-back");
  expect(app.texts()).toContain("It is a truth universally acknowledged.");
  expect(app.texts()).toContain("Frontispiece");

  // Open immersive menu to access book title and typography settings
  await app.keyboard.press("m");
  expect(app.texts()).toContain("Demo Novel");
  await app.press("id:novel-open-settings");
  expect(app.texts()).toContain("阅读排版设置");
  await app.press("id:novel-font-inc");
  expect(app.texts()).toContain("20pt");
  await app.press("id:novel-theme-sepia");

  // Clean up test history persisted by readers
  await Db.removeHistory("mangadex:demo-1");
  await Db.removeHistory("danbooru:99");
  await Db.removeHistory("gutendex:1342");
});

test("Pixiv Novel source adapter parses top list, series, inline images, and i.pximg.net URLs", async () => {
  const mockTransport: HttpTransport = {
    async fetch(req) {
      if (req.url.includes("www.pixiv.net/ajax/top/novel")) {
        return {
          status: 200,
          url: req.url,
          headers: {},
          bodyText: JSON.stringify({
            error: false,
            body: {
              thumbnails: {
                novel: [
                  {
                    id: "30013130",
                    title: "星海物语",
                    url: "https://i.pximg.net/c/600x600/novel-cover-master/cover.jpg",
                    userId: "9001",
                    userName: "作者A",
                    tags: ["原创"],
                    xRestrict: 1,
                  },
                ],
              },
              page: {
                ranking: { items: [{ id: "30013130" }] },
                newNovels: ["30013130"],
              },
            },
          }),
        };
      }
      if (req.url.includes("www.pixiv.net/ajax/novel/30013130?")) {
        return {
          status: 200,
          url: req.url,
          headers: {},
          bodyText: JSON.stringify({
            error: false,
            body: {
              id: "30013130",
              title: "星海物语",
              description: "简介",
              coverUrl: "https://i.pximg.net/novel-cover-master/cover.jpg",
              userId: "9001",
              userName: "作者A",
              content: "[chapter:序章]\n[b:[[rb:星空 > ほしぞら]]很美。]\n[uploadedimage:777]\n[newpage]\n尾声。",
              textEmbeddedImages: {
                "777": {
                  urls: {
                    medium: "https://i.pximg.net/novel-image/777.jpg",
                  },
                },
              },
              tags: { tags: [{ tag: "原创" }] },
            },
          }),
        };
      }
      throw new Error(`unexpected URL: ${req.url}`);
    },
  };

  const novelSource = createPixivNovelSource(mockTransport);
  const page = await novelSource.discover("novel", "daily");
  expect(page.items.length).toBe(1);
  expect(page.items[0].id).toBe("pixiv-novel:30013130");
  expect(page.items[0].coverUrl).toBe("https://i.pximg.net/c/600x600/novel-cover-master/cover.jpg");
  expect((await novelSource.discover("novel", "latest")).items.length).toBe(1);

  const detail = await novelSource.getDetail("30013130");
  expect(detail.item.coverUrl).toBe("https://i.pximg.net/novel-cover-master/cover.jpg");
  expect(detail.chapters!.length).toBe(1);

  const blocks = await novelSource.getNovelContent!(detail.chapters![0].externalId);
  expect(blocks).toEqual([
    { type: "text", text: "序章" },
    { type: "text", text: "星空很美。" },
    {
      type: "image",
      url: "https://i.pximg.net/novel-image/777.jpg",
      referer: "https://www.pixiv.net/",
    },
    { type: "text", text: "尾声。" },
  ]);
});

test("Wide Home aligns platform entries and supports keyboard navigation", async () => {
  const app = await open("./test/discover_persist.fixture.tsx", {
    platform: "macos", width: 1200, height: 800, locale: "zh-CN",
  });
  const first = app.layout("id:site-mangacopy")!;
  const second = app.layout("id:site-manhuagui")!;
  expect(first.y).toBe(second.y);
  expect(second.x).toBeGreaterThan(first.x + first.width);
  await app.keyboard.press("mod+2");
  expect(app.texts()).toContain("全部平台");
  await app.keyboard.press("mod+1");
  expect(app.texts()).toContain("Pixiv");
});

test("Home keeps a short last row in the same columns", async () => {
  const app = await open("./test/discover_persist.fixture.tsx", {
    platform: "macos", width: 1200, height: 800, locale: "zh-CN",
  });
  const sites = collectSiteNodes(app.layoutTree());
  const firstRowY = Math.min(...sites.map((site) => site.frame.y));
  const lastRowY = Math.max(...sites.map((site) => site.frame.y));
  const firstRow = sites.filter((site) => Math.abs(site.frame.y - firstRowY) < 1);
  const lastRow = sites.filter((site) => Math.abs(site.frame.y - lastRowY) < 1);

  expect(firstRow.length).toBeGreaterThan(1);
  expect(lastRow.length).toBeLessThan(firstRow.length);
  for (const site of lastRow) {
    expect(firstRow.some((first) => Math.abs(first.frame.x - site.frame.x) < 1)).toBe(true);
    expect(Math.abs(site.frame.width - firstRow[0].frame.width)).toBeLessThanOrEqual(1);
  }
});

test("Home shows each platform's own icon in desktop and mobile lists", async () => {
  const siteIds = listSites().map((site) => site.id).filter((id) => !id.startsWith("mock-"));
  for (const viewport of [
    { platform: "macos", width: 1200, height: 800 },
    { platform: "ios", width: 390, height: 844 },
  ] as const) {
    const app = await open("./test/discover_persist.fixture.tsx", { ...viewport, locale: "zh-CN" });
    const tree = app.layoutTree();
    for (const site of siteIds) {
      const entry = findLayoutNode(tree, `site-${site}`);
      expect(entry).not.toBeNull();
      expect(layoutNodeContainsImage(entry!)).toBe(true);
    }
    expect(layoutNodeContainsImage(findLayoutNode(tree, "site-mock-novel")!)).toBe(false);
  }
});

test("Pixiv shares site settings and reopens at the initial page from Home", async () => {
  const app = await open("./test/discover_persist.fixture.tsx", {
    width: 390, height: 844, locale: "zh-CN",
  });
  expect(app.texts()).not.toContain("Pixiv 小说");
  expect(app.texts()).not.toContain("搜索");
  expect(app.layout("id:site-manhuagui")!.y).toBeGreaterThan(app.layout("id:site-mangacopy")!.y);
  await app.press("role:button[Pixiv]");
  expect(app.texts()).toContain("日榜");
  expect(app.texts()).toContain("新人榜");
  await app.press("小说");
  expect(app.texts()).not.toContain("新人榜");
  await app.type("id:discover-search", "sky");
  await app.press("role:button[搜索]");
  expect(app.texts()).toContain("novel:official:sky");
  await app.press("role:button[Pixiv 站点设置]");
  await app.press("label:搜索站点");
  await app.press("hibiapi.getloli.com");
  await app.press("label:图片资源站");
  await app.press("i.pixiv.cat");
  expect(app.storage()["zaobi.pixiv.search"]).toBe("hibiapi.getloli.com");
  expect(app.storage()["zaobi.pixiv.image"]).toBe("i.pixiv.cat");
  expect(app.storage()["test.searches.pixiv-novel"]).toBe("1");
  await app.press("role:button[返回]");
  expect(app.storage()["test.searches.pixiv-novel"]).toBe("2");
  expect(app.texts()).toContain("novel:hibiapi.getloli.com:sky");
  await app.back();
  await app.press("role:button[Mock Novel]");
  expect(app.texts()).toContain("Persistent Novel Title");
  await app.back();
  await app.press("role:button[Pixiv]");
  expect(app.texts()).not.toContain("novel:hibiapi.getloli.com:sky");
  expect(app.texts()).toContain("日榜");
  expect(app.texts()).toContain("新人榜");
  await app.type("id:discover-search", "again");
  await app.press("role:button[搜索]");
  expect(app.texts()).toContain("illustration:hibiapi.getloli.com:again");
  await app.press("role:button[Pixiv 站点设置]");
  expect(app.texts()).toContain("i.pixiv.cat");
  expect(app.texts()).toContain("hibiapi.getloli.com");
});

test("Pixiv repeats the submitted search only on return after a site change", async () => {
  const app = await open("./test/discover_persist.fixture.tsx", { locale: "zh-CN" });
  const count = () => app.storage()["test.searches.pixiv"];
  await app.press("role:button[Pixiv]");
  await app.type("id:discover-search", "sky");
  await app.press("role:button[搜索]");
  await app.type("id:discover-search", "draft");
  await app.press("role:button[Pixiv 站点设置]");
  await app.press("label:图片资源站");
  await app.press("i.pixiv.re");
  expect(count()).toBe("1");
  await app.back();
  expect(count()).toBe("2");
  expect(app.texts()).toContain("illustration:official:sky");
  await app.press("role:button[Pixiv 站点设置]");
  await app.press("role:button[返回]");
  expect(count()).toBe("2");
  await app.press("role:button[Pixiv 站点设置]");
  await app.press("label:搜索站点");
  await app.press("hibiapi.getloli.com");
  expect(count()).toBe("2");
  await app.back();
  expect(count()).toBe("3");
  expect(app.texts()).toContain("illustration:hibiapi.getloli.com:sky");
});

test("Starting a series novel opens the selected work's chapter, not the first chapter", async () => {
  const app = await open("./test/novel_series.fixture.tsx", {
    platform: "macos", width: 1024, height: 768, locale: "zh-CN",
  });
  await app.press("role:button[Pixiv]");
  await app.press("role:tab[小说]");
  await app.press("id:media-card-pixiv-novel:2");
  await app.press("id:detail-start-reading");
  expect(app.texts()).toContain("Chapter 2");
  expect(app.texts()).toContain("Second chapter body");
  expect(app.texts()).not.toContain("First chapter body");
});

test("Discover list preserves loaded items after entering DetailPage and pressing Back", async () => {
  const app = await open("./test/discover_persist.fixture.tsx", {
    width: 1024,
    height: 768,
    locale: "zh-CN",
  });

  await app.press("role:button[Mock Novel]");
  expect(app.texts()).toContain("Persistent Novel Title");

  await app.press("id:media-card-mock-novel:book-1");
  expect(app.texts()).toContain("Detail summary");
  expect(app.texts()).toContain("Chapter 1");
  expect(app.shows("role:button[Author One]")).toBe(false);
  expect(app.shows("role:button[#mock-tag]")).toBe(false);
  expect(app.texts()).toContain("Author One");
  expect(app.texts()).toContain("#mock-tag");

  await app.press("id:detail-back");
  expect(app.texts()).toContain("Persistent Novel Title");

  // Switching to another source immediately clears the previous list while loading
  await app.press("role:button[返回]");
  await app.press("role:button[Mock Slow]");
  expect(app.texts()).not.toContain("Persistent Novel Title");
  expect(app.texts()).toContain("加载中");
});

test("adult-content gate on a work is confirmed explicitly and remembered for the reader", async () => {
  const app = await open("./test/adult_content.fixture.tsx", {
    width: 1024,
    height: 768,
    locale: "zh-CN",
  });

  await app.press("role:button[Mock Adult]");
  await app.press("id:media-card-mock-adult:book-1");
  expect(app.texts()).toContain("需要确认成人内容");
  expect(app.shows("role:button[确认并继续]")).toBe(true);
  expect(app.shows("role:button[重试]")).toBe(false);

  await app.press("role:button[确认并继续]");
  expect(app.texts()).toContain("Detail Gated Work");
  expect(app.texts()).toContain("Chapter 1");

  await app.press("id:detail-start-reading");
  expect(app.texts()).toContain("Confirmed chapter body");
});

test("adult-content gate on a chapter can be confirmed inside the novel reader", async () => {
  const app = await open("./test/adult_content.fixture.tsx", {
    width: 1024,
    height: 768,
    locale: "zh-CN",
  });

  await app.press("role:button[Mock Adult]");
  await app.press("id:media-card-mock-adult:book-2");
  await app.press("id:detail-start-reading");
  expect(app.texts()).toContain("需要确认成人内容");

  await app.press("role:button[确认并继续]");
  expect(app.texts()).toContain("Confirmed chapter body");
});

test("Manhuagui source adapter parses rank, detail chapters, and LZString packed pages", async () => {
  const mockTransport: HttpTransport = {
    async fetch(req) {
      if (req.url.includes("www.manhuagui.com/rank/")) {
        return {
          status: 200,
          url: req.url,
          headers: {},
          bodyText: `<table><tr><td class="rank-title"><h5><a href="/comic/26172/">测试漫画柜</a></h5> [连载]</td><td><a href="/author/1182/">作者甲</a></td></tr></table>`,
        };
      }
      if (req.url.includes("www.manhuagui.com/comic/26172/337333.html")) {
        // Real LZString-compressed packed script from manhuagui.com
        return {
          status: 200,
          url: req.url,
          headers: {},
          bodyText: `window["\\x65\\x76\\x61\\x6c"](function(p,a,c,k,e,d){return p;}('E.x({"n":5,"l":"k","j":"5.2","i":g,"f":"4","d":["4.2.3","o.2.3"],"p":q,"r":7,"D":"/C/h/B/4/","A":1,"y":"","z":w,"v":0,"u":{"e":t,"m":"s"}}).6();',41,41,'D7BWAcHNgdwUwEbmABhQRmAJgGzoOxbDgBOcAkgHYCWALiGvqijswKzMAszAzMAGbUANnADOIAMaUAhgFs4wHj3xK+wCdQAmwJNQnBAFYaAs5QBiABQDKgSudAbdqAGJUBhcoCB9QGhygGVcdM+SARbmRQRpRAAs4bX5pIVEFEUpgWnAYADkAVUgAWXB0kgBhcBz0AE4UAH1pGD0AQWACQoAOfHR0XELgUSFiMgA3cm0lFR5uallIABFpWmkdIQB7CQBrEol9SjgAD1petsnaAFdxYOD+cFEYUE0hAE9RUBKALwQJTBPucAng4At0gAkgA=='['\\x73\\x70\\x6c\\x69\\x63']('\\x7c'),0,{}))`,
        };
      }
      if (req.url.includes("www.manhuagui.com/comic/26172/")) {
        return {
          status: 200,
          url: req.url,
          headers: {},
          bodyText: `<h1>测试漫画柜</h1><div class="hcover"><img src="//cf.mhgui.com/cpic/h/26172.jpg" /></div><div class="chapter-list"><a href="/comic/26172/337334.html" title="002">002</a><a href="/comic/26172/337333.html" title="001">001</a></div>`,
        };
      }
      throw new Error(`unexpected URL: ${req.url}`);
    },
  };

  const mhg = createManhuaguiSource(mockTransport);
  const rank = await mhg.discover("manga", "popular");
  expect(rank.items.length).toBe(1);
  expect(rank.items[0].id).toBe("manhuagui:26172");

  const detail = await mhg.getDetail("26172");
  expect(detail.chapters!.length).toBe(2);
  expect(detail.chapters![0].title).toBe("001");
  expect(detail.chapters![1].title).toBe("002");

  const pages = await mhg.getMangaPages!(detail.chapters![0].externalId);
  expect(pages.length).toBe(2);
  expect(pages[0].url.startsWith("https://i.hamreus.com/")).toBe(true);
  expect(pages[0].referer).toBe("https://www.manhuagui.com/");
});

test("JM source adapter parses discover, search, detail, and chapter pages", async () => {
  expect(normalizeJmId("JM350234")).toBe("350234");
  const jm = createJmSource({
    async apiGet(path) {
      if (path.startsWith("/categories/filter")) {
        return JSON.stringify({
          total: 2,
          content: [{ id: 350234, author: "Author JM", name: "Sample JM", category: { title: "同人" } }],
        });
      }
      if (path === "/album?id=350234") {
        return JSON.stringify({
          id: 350234,
          name: "Sample JM",
          author: ["Author JM"],
          tags: ["中文"],
          series: [
            { id: "350235", name: "下", sort: 2 },
            { id: "350234", name: "上", sort: 1 },
          ],
          addtime: "1655254028",
        });
      }
      if (path === "/chapter?id=350235") {
        return JSON.stringify({
          name: "Sample JM 下",
          series_id: "350234",
          images: ["00001.webp", "../evil.webp", "00002.jpg"],
        });
      }
      return "";
    },
  });

  const page = await jm.discover("manga", "popular");
  expect(page.items.length).toBe(1);
  expect(page.items[0].id).toBe("jm:350234");
  expect(page.items[0].coverUrl).toBe("https://cdn-msp.jmapiproxy1.cc/media/albums/350234_3x4.jpg");

  const detail = await jm.getDetail("JM350234");
  expect(detail.chapters!.length).toBe(2);
  expect(detail.chapters![0].externalId).toBe("350234");
  expect(detail.chapters![1].externalId).toBe("350235");

  const pages = await jm.getMangaPages!("350235");
  expect(pages.length).toBe(2);
  expect(pages[0].url).toBe("https://cdn-msp.jmapiproxy1.cc/media/photos/350235/00001.webp");
});

test("Banshanren source adapter parses list, search, detail catalog, and chapter paragraphs", async () => {
  const listHtml = `
    <div class="latest-list">
      <a href="/novel/yehuo" class="latest-card" title="野火">
        <div class="latest-row">
          <img class="latest-cover encrypted-image" src="https://b.swiftpipe.net/static/image/loading.jpg" data-src="https://b.swiftpipe.net/image/cover/a1b5293dc4f24d27b261764dc20ac71d.webp" alt="野火封面">
          <div class="latest-copy">
            <div class="latest-title-row"><div class="latest-title">野火</div></div>
            <div class="latest-desc">简介文本 &amp; 更多</div>
            <div class="latest-bottom">
              <div class="latest-meta"><span class="latest-meta-a">夏多布里昂</span><span class="latest-status is-done">完结</span><span class="latest-meta-b">205章</span></div>
              <div class="latest-tags"><span class="latest-tag">#高H</span><span class="latest-tag">#1V1</span></div>
            </div>
          </div>
        </div>
      </a>
    </div>
    <form class="al-jump" data-url="/all/0-0-0-0-0-0-5-{page}/" data-total="222"></form>
  `;
  const searchHtml = `
    <div class="latest-list">
      <a href="/novel/yehuo" class="latest-card" title="野火">
        <div class="latest-row">
          <img class="latest-cover encrypted-image" src="https://b.swiftpipe.net/static/image/loading.jpg" data-src="https://b.swiftpipe.net/image/cover/a1b5293dc4f24d27b261764dc20ac71d.webp" alt="野火封面">
          <div class="latest-copy">
            <div class="latest-title">野火</div>
            <div class="latest-desc">搜索简介</div>
            <div class="latest-meta">完结 · 205章 · 夏多布里昂</div>
            <div class="latest-tags"><span class="latest-tag">#高H</span></div>
          </div>
        </div>
      </a>
    </div>
  `;
  const detailHtml = `
    <meta property="og:image" content="https://b.swiftpipe.net/thumb/a1b5293dc4f24d27b261764dc20ac71d.webp">
    <section class="dt-hero">
      <div class="dt-cover"><div class="cv"><img class="encrypted-image" src="https://b.swiftpipe.net/static/image/loading.jpg" data-src="https://b.swiftpipe.net/image/cover/a1b5293dc4f24d27b261764dc20ac71d.webp" alt="野火"></div></div>
      <div class="dt-intro">
        <span class="dt-status-pill is-finished">已完结</span>
        <div class="dt-tags"><a class="dt-tag" href="/all/0-5-0-0-0-0-1-1/">BG言情</a></div>
        <h1 class="dt-title">野火</h1>
        <div class="dt-byline"><a class="dt-author" href="/author/%E5%A4%8F%E5%A4%9A%E5%B8%83%E9%87%8C%E6%98%82" title="夏多布里昂的全部作品">夏多布里昂 · 著</a></div>
        <div class="latest-tags latest-tags-hero">
          <a class="latest-tag" href="/all/0-0-0-0-0-1-1-1/"><span class="latest-tag-hash">#</span>高H</a>
        </div>
      </div>
    </section>
    <a class="dt-cat-strip" href="/novel/yehuo/1248504367464580203"><span class="dt-cat-strip-time"><span data-ago="1777835349000">2026.05.04</span></span></a>
    <p class="dt-summary-text" id="dtSummary">大一暑假，林晚晚去山里写生。</p>
    <div class="dt-cat-vols" data-partial="1" data-src="/novel/yehuo/catalog">
      <div class="dt-cat-vol">
        <span class="dt-cat-vol-name">正文</span>
        <div class="dt-chapters">
          <a href="/novel/yehuo/1248504367464580203" class="dt-ch" data-no="1" title="第1章 父女相聚">
            <div class="dt-ch-main"><span class="dt-ch-name">第1章 父女相聚</span><span class="dt-ch-time">2026.05.04</span></div>
          </a>
          <a href="/novel/yehuo/1248504367468774508" class="dt-ch" data-no="2" title="第2章 偷看爸爸洗澡">
            <div class="dt-ch-main"><span class="dt-ch-name">第2章 偷看爸爸洗澡</span><span class="dt-ch-time">2026.05.04</span></div>
          </a>
        </div>
      </div>
    </div>
  `;
  const catalogHtml = `
    <div class="dt-cat-vol">
      <span class="dt-cat-vol-name">第一卷 求粮</span>
      <a href="/novel/yehuo/1248504367464580203" class="dt-ch" data-no="1" title="第1章 父女相聚"><span class="dt-ch-name">第1章 父女相聚</span><span class="dt-ch-time">2026.05.04</span></a>
      <a href="/novel/yehuo/1248504367468774508" class="dt-ch" data-no="2" title="第2章 偷看爸爸洗澡"><span class="dt-ch-name">第2章 偷看爸爸洗澡</span><span class="dt-ch-time">2026.05.04</span></a>
    </div>
    <div class="dt-cat-vol">
      <span class="dt-cat-vol-name">第二卷 办事</span>
      <a href="/novel/yehuo/1248504367468774509" class="dt-ch" data-no="3" title="第3章 被爸爸顶到了"><span class="dt-ch-name">第3章 被爸爸顶到了</span><span class="dt-ch-time">2026.05.05</span></a>
    </div>
  `;
  const chapterHtml = `
    <main class="rd-stage"><article class="rd-content" id="rdContent">
      <h1 class="rd-ch-title">第1章 父女相聚</h1>
      <p class="rd-ch-sub">本章 1,805 字</p>
      <p class="rd-p" data-pid="0">林晚晚和爸爸有两年没见面了。<button type="button" class="rd-p-ghost" data-pid="0"><svg class="ic"></svg></button></p>
      <p class="rd-p" data-pid="1">第二段 &amp; 更多内容<br>换行</p>
    </article></main>
  `;

  const requestedUrls: string[] = [];
  const transport: HttpTransport = {
    async fetch(req) {
      requestedUrls.push(req.url);
      let bodyText: string | undefined;
      if (req.url.includes("/search/index")) {
        bodyText = searchHtml;
      } else if (req.url.endsWith("/novel/yehuo/catalog")) {
        bodyText = catalogHtml;
      } else if (req.url.endsWith("/novel/yehuo")) {
        bodyText = detailHtml;
      } else if (req.url.includes("/novel/yehuo/")) {
        bodyText = chapterHtml;
      } else if (req.url.includes("/all/")) {
        bodyText = listHtml;
      } else if (req.url.includes("/author/")) {
        bodyText = listHtml;
      }
      if (bodyText === undefined) throw new Error(`unexpected URL: ${req.url}`);
      return { status: 200, url: req.url, headers: {}, bodyText };
    },
  };

  const source = createBanshanrenSource(transport);
  const page = await source.discover("novel", "popular");
  expect(page.items.length).toBe(1);
  expect(page.items[0].id).toBe("banshanren:yehuo");
  expect(page.items[0].title).toBe("野火");
  expect(page.items[0].coverUrl).toBe(
    "https://b.swiftpipe.net/thumb/a1b5293dc4f24d27b261764dc20ac71d.webp",
  );
  expect(page.items[0].coverReferer).toBe("https://www.banshanren.com/");
  expect(page.items[0].authors[0].name).toBe("夏多布里昂");
  expect(page.items[0].tags.map((tag) => tag.name)).toEqual(["高H", "1V1"]);
  expect(page.items[0].status).toBe("completed");
  expect(page.items[0].summary).toBe("简介文本 & 更多");
  expect(page.hasNext).toBe(true);
  expect(page.nextCursor).toBe("2");

  await source.discover("novel", "updated");
  expect(requestedUrls).toContain(
    "https://www.banshanren.com/all/0-0-0-0-0-0-5-1/",
  );
  expect(requestedUrls).toContain(
    "https://www.banshanren.com/all/0-0-0-0-0-0-2-1/",
  );

  const search = await source.search("novel", "野火");
  expect(search.items[0].authors[0].name).toBe("夏多布里昂");
  expect(search.items[0].status).toBe("completed");

  const detail = await source.getDetail("yehuo");
  expect(detail.item.title).toBe("野火");
  expect(detail.item.authors[0]).toEqual({ id: "夏多布里昂", name: "夏多布里昂" });
  expect(detail.item.tags[0]).toEqual({ id: "1", name: "高H" });
  expect(detail.item.summary).toBe("大一暑假，林晚晚去山里写生。");
  expect(detail.item.updatedAt).toBe(1777835349000);
  expect(detail.chapters!.map((chapter) => chapter.title)).toEqual([
    "第1章 父女相聚",
    "第2章 偷看爸爸洗澡",
    "第3章 被爸爸顶到了",
  ]);
  expect(detail.chapters![2].volume).toBe("第二卷 办事");
  expect(detail.chapters![0].externalId).toBe("yehuo/1248504367464580203");

  const blocks = await source.getNovelContent!(detail.chapters![0].externalId);
  expect(blocks).toEqual([
    { type: "text", text: "林晚晚和爸爸有两年没见面了。" },
    { type: "text", text: "第二段 & 更多内容\n换行" },
  ]);

  const authorWorks = await source.getAuthorWorks!("夏多布里昂");
  expect(authorWorks.items[0].id).toBe("banshanren:yehuo");
  const tagWorks = await source.getTagWorks!("1");
  expect(tagWorks.items[0].id).toBe("banshanren:yehuo");
});

test("mobile viewport shows 2-column MediaGrid and native back pops DetailPage", async () => {
  const app = await open("./test/discover_persist.fixture.tsx", {
    width: 390,
    height: 844,
    locale: "zh-CN",
  });

  await app.press("role:button[Mock Novel]");

  const cell1 = app.layout("id:media-cell-mock-novel:book-1");
  const cell2 = app.layout("id:media-cell-mock-novel:book-2");
  expect(cell1).not.toBeNull();
  expect(cell2).not.toBeNull();
  // Both cards must sit side by side on the same row and fill the 390pt viewport evenly.
  expect(Math.abs(cell1!.y - cell2!.y)).toBeLessThan(4);
  expect(cell2!.x).toBeGreaterThan(cell1!.x + cell1!.width);
  expect(Math.abs(cell1!.width - cell2!.width)).toBeLessThan(4);
  expect(cell1!.width + cell2!.width).toBeGreaterThan(330);

  // Open DetailPage, then trigger native system back (app.back()) to pop back to Discover.
  await app.press("id:media-card-mock-novel:book-1");
  expect(app.texts()).toContain("Detail summary");

  await app.back();
  expect(app.texts()).toContain("Persistent Novel Title");
  expect(app.texts()).toContain("Second Mobile Column Title");
});
