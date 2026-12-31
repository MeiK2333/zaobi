import { expect, open, test } from "nsh/test";

const reader = () => open("../../../test/reader_menu.fixture.tsx", { locale: "zh-CN", width: 390, height: 844, clock: {} });

test("reader menu locates the current chapter and preserves identity after reversing", async () => {
  const app = await reader();
  await app.press("role:button[目录]");
  await app.waitFor("id:manga-chapter-chapter:179");
  expect(app.layout("id:manga-chapter-chapter:179")!.clipped).toBe(false);
  await app.press("role:switch[倒序]");
  await app.press("id:manga-chapter-chapter:178");
  expect(app.storage().panel).toBe("false");
  expect(app.texts()).toContain("Chapter 179");
});

test("reader menu changes only the current book until explicitly saving defaults", async () => {
  const app = await reader();
  await app.press("role:button[设置]");
  await app.press("id:manga-mode-double");
  await app.press("id:manga-mode-rtl");
  await app.press("role:switch[首页单独显示]");
  expect(app.storage().default).toBe(undefined);
  await app.press("role:button[设为新书默认]");
  expect(JSON.parse(app.storage().default)).toEqual({ mode: "double", rtl: true, offset: true });
  await app.press("role:button[完成]");
  expect(app.layout("role:button[下一页]")!.x < app.layout("role:button[上一页]")!.x).toBe(true);
  await app.press("role:button[下一页]");
  expect(app.storage().step).toBe("1");
});

test("reader menu commits only once per slider drag", async () => {
  const app = await reader();
  await app.dragAndHold("role:adjustable[本章进度]", { x: 40, y: 0 });
  expect(app.texts()).toContain("8 / 11");
  const preview = app.layout("id:manga-page-preview")!;
  expect(preview.y + preview.height <= app.layout("id:manga-progress")!.y).toBe(true);
  expect(app.storage().seek1).toBe(undefined);
  await app.drop();
  expect(app.layout("id:manga-page-preview")).toBe(null);
  expect(Number(app.storage().seek1)).toBeGreaterThan(0.5);
  expect(app.storage().seek2).toBe(undefined);
});

test("reader menu keeps the current chapter visible in landscape and returns on Escape", async () => {
  const app = await open("../../../test/reader_menu.fixture.tsx", {
    width: 844, height: 390, platform: "android", locale: "en-US", colorScheme: "dark",
    reducedMotion: true, fontScale: 1.25, clock: {},
  });
  await app.press("role:button[Chapters]");
  const current = app.layout("id:manga-chapter-chapter:179")!;
  expect(current.clipped).toBe(false);
  expect(current.y + current.height <= 390).toBe(true);
  await app.keyboard.press("escape");
  expect(app.storage().panel).toBe("false");
});
