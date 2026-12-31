import { expect, open, test } from "nsh/test";

test("Pixiv site speed test marks the fastest route without changing the selection", async () => {
  const app = await open("../../test/pixiv_settings.fixture.tsx", {
    clock: {},
    locale: "zh-CN",
    width: 390,
    height: 844,
    storage: { scenario: "results" },
  });

  expect(app.texts()).not.toContain("测速结果");
  expect(app.accessibility("role:button[测速]")!.busy).toBe(false);

  await app.press("role:button[测速]");
  expect(app.texts()).toContain("正在测速…");
  expect(app.accessibility("role:button[测速]")!.busy).toBe(true);

  await app.waitFor("测速结果");

  const searchOfficial = app.texts("id:pixiv-speed-search-official").join("");
  expect(searchOfficial).toContain("官方");
  expect(searchOfficial).toContain("最快");
  expect(searchOfficial).toContain("320 毫秒");
  const searchHibi = app.texts("id:pixiv-speed-search-hibiapi.getloli.com").join("");
  expect(searchHibi).toContain("hibiapi.getloli.com");
  expect(searchHibi).toContain("失败");
  expect(searchHibi).not.toContain("最快");

  const imageOfficial = app.texts("id:pixiv-speed-image-official").join("");
  expect(imageOfficial).toContain("260 毫秒");
  expect(imageOfficial).not.toContain("最快");
  const imageRe = app.texts("id:pixiv-speed-image-i.pixiv.re").join("");
  expect(imageRe).toContain("i.pixiv.re");
  expect(imageRe).toContain("最快");
  expect(imageRe).toContain("140 毫秒");
  expect(app.texts("id:pixiv-speed-image-i.pixiv.nl").join("")).toContain("失败");

  expect(app.storage()["zaobi.pixiv.search"]).toBe(undefined);
  expect(app.storage()["zaobi.pixiv.image"]).toBe(undefined);
});

test("Pixiv site speed test explains when no probe image was available", async () => {
  const app = await open("../../test/pixiv_settings.fixture.tsx", {
    clock: {},
    locale: "zh-CN",
    storage: { scenario: "unavailable" },
  });

  await app.press("role:button[测速]");
  await app.waitFor("测速结果");

  expect(app.texts()).toContain("未能取得测试图片，请检查网络后重试。");
  expect(app.texts("id:pixiv-speed-image-official")).toEqual([]);
  expect(app.texts("id:pixiv-speed-search-official").join("")).toContain("最快");
});

test("Pixiv site speed test reports an unexpected failure without losing the page", async () => {
  const app = await open("../../test/pixiv_settings.fixture.tsx", {
    clock: {},
    locale: "zh-CN",
    storage: { scenario: "error" },
  });

  await app.press("role:button[测速]");
  await app.waitFor("测速未能完成，请重试。");

  expect(app.texts()).toContain("测速未能完成，请重试。");
  expect(app.accessibility("role:button[测速]")!.busy).toBe(false);
});
