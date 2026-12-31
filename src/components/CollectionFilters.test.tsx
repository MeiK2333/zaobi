import { expect, open, test } from "nsh/test";

test("collection filters combine Pixiv sections and intersect with media kind", async () => {
  const app = await open("../../test/collection.fixture.tsx", { locale: "zh-CN", width: 390, height: 844 });
  expect(app.texts()).toContain("unregistered");
  await app.press("全部平台");
  await app.press("Pixiv");
  expect(app.texts()).toContain("pixiv");
  expect(app.texts()).toContain("pixiv-novel");
  expect(app.texts().includes("banshanren")).toBe(false);
  expect(app.texts().includes("unregistered")).toBe(false);
  await app.press("小说");
  expect(app.texts().includes("pixiv")).toBe(false);
  expect(app.texts()).toContain("pixiv-novel");
  expect(app.texts().includes("banshanren")).toBe(false);
  await app.press("Pixiv");
  await app.press("全部平台");
  expect(app.texts()).toContain("banshanren");
  expect(app.texts().includes("unregistered")).toBe(false);
});
