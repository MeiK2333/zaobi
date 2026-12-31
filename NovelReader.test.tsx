import { expect, open, test } from "nsh/test";
import { findPageForAnchor, paginateChapter } from "./src/readers/novel/pagination";
import type { NovelBlock } from "./src/core/types";

test("pagination splits long chapters, respects wide double-column, and preserves anchors", () => {
  const blocks: NovelBlock[] = Array.from({ length: 30 }, (_, i) => ({
    type: "text",
    text: `第 ${i + 1} 段测试文本，用于验证分页引擎在单栏与双栏模式下的断行与定位能力。`,
  }));

  const narrow = paginateChapter({
    chapterTitle: "第一章",
    blocks,
    viewportWidth: 390,
    viewportHeight: 700,
    fontSize: 18,
    lineHeightRatio: 1.75,
    paragraphGap: 16,
    horizontalPadding: 20,
    firstLineIndent: true,
    singleColumn: false,
  });
  expect(narrow.columnCount).toBe(1);
  expect(narrow.pages.length > 2).toBe(true);

  const wide = paginateChapter({
    chapterTitle: "第一章",
    blocks,
    viewportWidth: 1100,
    viewportHeight: 700,
    fontSize: 18,
    lineHeightRatio: 1.75,
    paragraphGap: 16,
    horizontalPadding: 20,
    firstLineIndent: true,
    singleColumn: false,
  });
  expect(wide.columnCount).toBe(2);
  expect(wide.pages.length < narrow.pages.length).toBe(true);

  const lockedSingle = paginateChapter({
    chapterTitle: "第一章",
    blocks,
    viewportWidth: 1100,
    viewportHeight: 700,
    fontSize: 18,
    lineHeightRatio: 1.75,
    paragraphGap: 16,
    horizontalPadding: 20,
    firstLineIndent: true,
    singleColumn: true,
  });
  expect(lockedSingle.columnCount).toBe(1);

  const midAnchor = narrow.pages[1].startAnchor;
  const restoredIdx = findPageForAnchor(wide.pages, midAnchor);
  expect(restoredIdx >= 0 && restoredIdx < wide.pages.length).toBe(true);

  // Every page's own startAnchor must resolve back to that exact page, including
  // a final two-column page that only fills the left column mid-paragraph.
  for (let i = 0; i < wide.pages.length; i++) {
    expect(findPageForAnchor(wide.pages, wide.pages[i].startAnchor)).toBe(i);
  }
});

test("two-column novel reader returns to the actual last page when stepping back from the next chapter", async () => {
  const app = await openReader(1100, 700);
  expect(app.texts()).toContain("第一章 启程");

  // Advance to the end of chapter 1 and cross into chapter 2, recording chapter 1's last page label.
  let lastCh1PageLabel = "";
  for (let i = 0; i < 12; i++) {
    const texts = app.texts();
    if (texts.includes("第二章 星门")) break;
    const label = texts.find((line) => /^第 \d+ \/ \d+ 页/.test(line));
    if (label) lastCh1PageLabel = label;
    await app.press("id:novel-paged-viewport", { position: { x: 1000, y: 350 } });
  }
  expect(app.texts()).toContain("第二章 星门");
  expect(lastCh1PageLabel).not.toBe("");

  // Step back from page 1 of chapter 2: must land on chapter 1's last page, not the second-to-last.
  await app.press("id:novel-paged-viewport", { position: { x: 100, y: 350 } });
  expect(app.texts()).toContain("第一章 启程");
  expect(app.texts()).toContain(lastCh1PageLabel);
});

const openReader = (width = 390, height = 844) =>
  open("./test/novel_reader.fixture.tsx", { clock: {}, locale: "zh-CN", width, height });

test("novel reader starts immersive, toggles menu via center tap or M, and turns pages across chapters", async () => {
  const app = await openReader(390, 844);

  // Immersive by default: menu controls are hidden, minimalist header/footer visible
  expect(app.texts()).not.toContain("星海漫游指南");
  expect(app.texts()).toContain("第一章 启程");

  // Center tap toggles immersive menu open and closed
  await app.press("id:novel-paged-viewport", { position: { x: 195, y: 400 } });
  expect(app.texts()).toContain("星海漫游指南");
  expect(app.texts()).toContain("目录");

  await app.keyboard.press("escape");
  expect(app.texts()).not.toContain("星海漫游指南");

  // Turn pages via right-side tap until crossing into chapter 2 automatically
  for (let i = 0; i < 12; i++) {
    if (app.texts().includes("第二章 星门")) break;
    await app.press("id:novel-paged-viewport", { position: { x: 350, y: 400 } });
  }
  expect(app.texts()).toContain("第二章 星门");

  // Turn back from page 1 of chapter 2 crosses back to chapter 1
  await app.press("id:novel-paged-viewport", { position: { x: 40, y: 400 } });
  expect(app.texts()).toContain("第一章 启程");
});

test("novel reader supports directory navigation, typography settings, and seamless scroll mode", async () => {
  const app = await openReader(390, 844);

  // Open menu and directory sheet, jump to chapter 2
  await app.keyboard.press("m");
  await app.press("id:novel-directory");
  await app.press("id:novel-chapter-novel:demo:2");
  expect(app.texts()).toContain("第二章 星门");

  // Open settings, test 5 themes & margin & mode switch to scroll
  await app.keyboard.press("m");
  await app.press("id:novel-open-settings");
  await app.press("id:novel-theme-green");
  await app.press("id:novel-theme-night");
  await app.press("id:novel-margin-inc");
  expect(app.texts()).toContain("24pt");
  await app.press("id:novel-mode-scroll");
  await app.press("id:novel-settings-done");
  await app.keyboard.press("m");

  // In continuous scroll mode, scrolling near the bottom of chapter 2 triggers chapter 3 load (fails once inline, then retries cleanly)
  await app.scroll("id:novel-scroll", 1200);
  await app.waitFor("role:button[重试]");
  // Current chapter 2 text is still visible (not wiped out by next-chapter error)
  expect(app.texts().some((line) => line.includes("第二章第 1 段"))).toBe(true);

  await app.press("role:button[重试]");
  await app.waitFor("第三章 终局");
  expect(app.texts().some((line) => line.includes("第三章正文"))).toBe(true);
});
