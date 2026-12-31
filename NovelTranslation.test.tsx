import { expect, open, test } from "nsh/test";
import { translateBatch } from "./src/core/translation";
import { chapterTranslation } from "./src/readers/novel/translation";

test("novel translation sends only text and rejects malformed or mismatched responses", async () => {
  const row = { translations: [{ text: "早安", to: "zh-Hans" }] };
  const result = await translateBatch(["Morning"], async req => {
    expect(req.url).toBe("https://edge.microsoft.com/translate/translatetext?to=zh-Hans&isEnterpriseClient=false");
    expect(req.method).toBe("POST");
    expect(req.headers).toEqual({ "Content-Type": "application/json" });
    expect(req.body).toBe('["Morning"]');
    return { status: 200, headers: {}, url: req.url, bodyText: JSON.stringify([row]) };
  });
  expect(result).toEqual(["早安"]);
  for (const bodyText of ["bad json", "[]", "[{}]", JSON.stringify([row, row]), '[{"translations":[{"text":"a","to":"en"}]}]']) {
    const failed = await translateBatch(["a"], async req => ({ status: 200, headers: {}, url: req.url, bodyText }))
      .then(() => false, () => true);
    expect(failed).toBe(true);
  }
});

test("novel translation preserves long paragraphs, surrogate pairs and image positions", async () => {
  const text = "a".repeat(2999) + "🌙" + "尾声。".repeat(1200);
  const job = chapterTranslation([{ type: "image", url: "private", caption: "caption" },
    { type: "text", text }, { type: "text", text: "  " }, { type: "text", text: "End" }]);
  while (job.completed < job.total) await job.next(async parts => {
    expect(parts.join("").length <= 3000).toBe(true);
    expect(parts.some(part => /[\uD800-\uDBFF]$/.test(part))).toBe(false);
    return parts;
  });
  expect(job.translated[0]).toBe(undefined);
  expect(job.translated[1]).toBe(text);
  expect(job.translated[2]).toBe(undefined);
  expect(job.translated[3]).toBe("End");
});

const reader = () => open("./test/novel_translation.fixture.tsx", { clock: {}, locale: "zh-CN", width: 390, height: 844 });

test("novel translation waits for permission, retries only the failed batch and toggles locally", async () => {
  const app = await reader();
  await app.keyboard.press("m");
  await app.press("role:button[翻译本章]");
  await app.press("role:button[取消]");
  expect(app.storage().call1).toBe(undefined);
  await app.press("role:button[翻译本章]");
  await app.press("role:button[翻译为简体中文]");
  await app.waitFor("role:button[重试]");
  expect(app.texts()).toContain("Paragraph 0");
  expect(app.storage().call2).toBe("Paragraph 30");
  await app.press("role:button[重试]");
  await app.waitFor("role:button[查看原文]");
  expect(app.storage().call3).toBe("Paragraph 30");
  expect(app.texts()).toContain("\u3000\u3000译文 Paragraph 0");
  await app.press("role:button[查看原文]");
  expect(app.texts()).toContain("Paragraph 0");
  await app.press("role:button[查看译文]");
  expect(app.texts()).toContain("\u3000\u3000译文 Paragraph 0");
  expect(app.storage().call4).toBe(undefined);
});

test("novel translation cancellation prevents later batches", async () => {
  const app = await reader();
  await app.keyboard.press("m");
  await app.press("role:button[翻译本章]");
  await app.press("role:button[翻译为简体中文]");
  await app.press("role:button[取消翻译]");
  await app.clock!.runFor(500);
  expect(app.storage().call1).toBe("Paragraph 0");
  expect(app.storage().call2).toBe(undefined);
  expect(app.texts()).toContain("翻译本章");
});

test("novel translation discards late results after chapter navigation", async () => {
  const app = await reader();
  await app.keyboard.press("m");
  await app.press("role:button[翻译本章]");
  await app.press("role:button[翻译为简体中文]");
  await app.press("role:button[下一章]");
  await app.clock!.runFor(500);
  expect(app.storage().call2).toBe(undefined);
  expect(app.texts()).toContain("Next chapter");
  await app.keyboard.press("m");
  expect(app.texts()).toContain("翻译本章");
});

test("novel translation anchors the paragraph after text reflows", async () => {
  const app = await reader();
  await app.keyboard.press("m");
  await app.press("id:novel-toggle-mode");
  await app.press("role:button[翻译本章]");
  await app.press("role:button[翻译为简体中文]");
  await app.waitFor("role:button[重试]");
  await app.keyboard.press("m");
  await app.scroll("id:novel-scroll", 300);
  const y = app.layout("Paragraph 10")!.y - app.layout("id:novel-scroll")!.y;
  expect(app.layout("Paragraph 1")!.clipped).toBe(true);
  await app.press("role:button[重试]");
  await app.waitFor("\u3000\u3000译文 Paragraph 10");
  const translatedY = app.layout("\u3000\u3000译文 Paragraph 10")!.y - app.layout("id:novel-scroll")!.y;
  expect(Math.abs(y - translatedY) < 2).toBe(true);
  await app.keyboard.press("m");
  await app.press("role:button[查看原文]");
  expect(Math.abs(y - (app.layout("Paragraph 10")!.y - app.layout("id:novel-scroll")!.y)) < 2).toBe(true);
});

test("novel translation shortcut opens the notice and Escape dismisses without sending", async () => {
  const app = await reader();
  await app.keyboard.press("mod+shift+t");
  expect(app.texts()).toContain("翻译为简体中文");
  await app.keyboard.press("escape");
  expect(app.texts()).not.toContain("翻译为简体中文");
  expect(app.storage().call1).toBe(undefined);
});

test("novel translation leaves room for reader commands in narrow English windows", async () => {
  const app = await open("./test/novel_translation.fixture.tsx", { clock: {}, locale: "en", width: 320, height: 640 });
  await app.keyboard.press("m");
  const back = app.layout("role:button[Back]")!;
  const translate = app.layout("role:button[Translate chapter]")!;
  expect(back.y + back.height <= translate.y || back.x + back.width <= translate.x).toBe(true);
  expect(app.layout("role:button[Typography]")!.clipped).toBe(false);
});
