import { expect, test } from "nsh/test";
import { Db } from "./src/core/bridge";
import {
  consumeMangaHint, findHistoryForMedia, loadReaderSettings, mangaPreferences, readerSettings,
  recordReadHistory, removeHistoryEntry, saveMangaPreferences,
} from "./src/core/store";

test("manga preferences migrate direction and keep a work separate from defaults after reload", async () => {
  const original = await Db.getSetting("reader_settings");
  try {
    await Db.setSetting("reader_settings", JSON.stringify({ mangaMode: "single-rtl", novelFontSize: 22 }));
    await loadReaderSettings();
    const first = mangaPreferences("a:1");
    expect(first.mode).toBe("single");
    expect(first.rtl).toBe(true);
    expect(first.offset).toBe(false);
    expect(consumeMangaHint()).toBe(true);
    expect(consumeMangaHint()).toBe(false);
    const save = saveMangaPreferences("a:1", { mode: "double", rtl: true, offset: true });
    expect(mangaPreferences("b:1").mode).toBe("single");
    await Promise.all([save, saveMangaPreferences(null, { mode: "webtoon", rtl: false, offset: false })]);
    await loadReaderSettings();
    expect(consumeMangaHint()).toBe(false);
    expect(mangaPreferences("a:1").mode).toBe("double");
    expect(mangaPreferences("a:1").rtl).toBe(true);
    expect(mangaPreferences("a:1").offset).toBe(true);
    expect(mangaPreferences("b:1").mode).toBe("webtoon");
    expect(mangaPreferences("b:1").rtl).toBe(false);
    expect(readerSettings().novelFontSize).toBe(22);
  } finally {
    await Db.setSetting("reader_settings", original ?? "{}");
    await loadReaderSettings();
  }
});

test("manga history keeps the fraction inside a page and accepts page-only records", async () => {
  const item = {
    id: "test-source:fraction", sourceId: "test-source", externalId: "fraction", kind: "manga" as const,
    title: "Test", coverUrl: "", authors: [], tags: [], updatedAt: Date.now(),
  };
  const chapterId = `${item.id}:ch-1`;
  try {
    for (const fraction of [undefined, 0.625]) {
      await recordReadHistory({ item, chapterId, position: { kind: "manga", page: 3, total: 10, fraction } });
      const entry = findHistoryForMedia(item.id);
      expect(entry?.chapterId).toBe(chapterId);
      if (entry?.position.kind !== "manga") throw new Error("Missing manga history");
      expect(entry.position.page).toBe(3);
      expect(entry.position.fraction).toBe(fraction);
    }
  } finally {
    await removeHistoryEntry(item.id);
  }
});
