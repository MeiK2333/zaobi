import { expect, open, test } from "nsh/test";

test("MangaImage only retries the failed page on request", async () => {
  const app = await open("../../../test/manga_image.fixture.tsx", {
    platform: "ios", width: 390, height: 844, locale: "zh-CN", clock: {},
  });
  expect(app.texts()).toContain("Failures: 0");
  await app.press("role:button[Load]");
  expect(app.texts().includes("正在加载第 8 页")).toBe(false);
  await app.clock!.fastForward(300);
  expect(app.texts()).toContain("正在加载第 8 页");
  await app.clock!.fastForward(3800);
  expect(app.texts()).toContain("仍在加载第 8 页");
  await app.clock!.fastForward(1000);
  await app.waitFor("text:第 8 页加载失败");
  await app.clock!.fastForward(5000);
  expect(app.texts()).toContain("Failures: 1");
  const retry = app.layout("role:button[重试]")!;
  expect(retry.y).toBeGreaterThan(100);
  expect(retry.y).toBeLessThan(400);
  await app.press("role:button[重试]");
  await app.clock!.fastForward(5100);
  await app.waitFor("text:Failures: 2");
});

test("MangaImage ignores the previous page's late error and resets the slow timer", async () => {
  const app = await open("../../../test/manga_image.fixture.tsx", {
    platform: "android", width: 390, height: 844, locale: "zh-CN", clock: {}, colorScheme: "dark",
  });
  await app.press("role:button[Load]");
  await app.clock!.fastForward(4100);
  await app.press("role:button[Next]");
  await app.clock!.fastForward(1200);
  expect(app.texts()).toContain("正在加载第 9 页");
  expect(app.texts()).toContain("Failures: 0");
});
