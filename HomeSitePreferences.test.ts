import { expect, test } from "nsh/test";
import { Db } from "./src/core/bridge";
import {
  exportBackupJson,
  homeSitePreferences,
  importBackupJson,
  loadHomeSitePreferences,
  resetHomeSitePreferences,
  saveHomeSitePreferences,
} from "./src/core/store";
import {
  isDefaultHomeSitePreferences,
  listSites,
  moveHomeSiteByOffset,
  moveHomeSiteRelative,
  resolveHomeSites,
  setHomeSiteVisible,
  type Site,
} from "./src/sites/registry";

const SAMPLE_SITES: Site[] = [
  { id: "a", name: "Site A", sourceIds: ["a"] },
  { id: "b", name: "Site B", sourceIds: ["b"] },
  { id: "c", name: "Site C", sourceIds: ["c"] },
  { id: "d", name: "Site D", sourceIds: ["d"] },
];

test("listSites defaults to pinyin and letter order", () => {
  expect(listSites().map((site) => site.id)).toEqual([
    "dushu96",
    "ao3",
    "asianfanfics",
    "banshanren",
    "manhuabika",
    "biquge365",
    "d8zw",
    "dingdian_xiaoshuo",
    "ehentai",
    "jm",
    "mangacopy",
    "manhuagui",
    "nhentai",
    "pixiv",
    "royalroad",
    "wuxiaworld",
    "xbiquge_info",
  ]);
});

test("resolveHomeSites appends newly added sites, prunes unknown IDs, and prevents all-hidden dead end", () => {
  const resolved = resolveHomeSites(SAMPLE_SITES, {
    order: ["c", "removed", "a"],
    hidden: ["a", "removed"],
  });
  expect(resolved.map((e) => e.site.id)).toEqual(["c", "a", "b", "d"]);
  expect(resolved.map((e) => e.hidden)).toEqual([false, true, false, false]);
  expect(isDefaultHomeSitePreferences(SAMPLE_SITES, { order: [], hidden: [] })).toBe(true);
  expect(isDefaultHomeSitePreferences(SAMPLE_SITES, { order: ["a", "b", "c", "d"], hidden: [] })).toBe(true);
  expect(isDefaultHomeSitePreferences(SAMPLE_SITES, { order: ["b", "a", "c", "d"], hidden: [] })).toBe(false);
  expect(isDefaultHomeSitePreferences(SAMPLE_SITES, { order: [], hidden: ["b"] })).toBe(false);

  // Corrupted/legacy data hiding every site still keeps the first site visible.
  const allHidden = resolveHomeSites(SAMPLE_SITES, {
    order: ["d", "c", "b", "a"],
    hidden: ["a", "b", "c", "d"],
  });
  expect(allHidden[0].site.id).toBe("d");
  expect(allHidden[0].hidden).toBe(false);
  expect(allHidden.slice(1).every((e) => e.hidden)).toBe(true);
});

test("moveHomeSiteByOffset, moveHomeSiteRelative, and setHomeSiteVisible maintain order and last-visible invariant", () => {
  const initial = { order: [], hidden: [] };

  // Move up/down boundaries
  expect(moveHomeSiteByOffset(SAMPLE_SITES, initial, "a", -1)).toBe(null);
  expect(moveHomeSiteByOffset(SAMPLE_SITES, initial, "d", 1)).toBe(null);

  const movedDown = moveHomeSiteByOffset(SAMPLE_SITES, initial, "a", 1)!;
  expect(movedDown.order).toEqual(["b", "a", "c", "d"]);

  // Drag downward (before/after) and upward (before/after)
  const dragBefore = moveHomeSiteRelative(SAMPLE_SITES, initial, "a", "c", "before")!;
  expect(dragBefore.order).toEqual(["b", "a", "c", "d"]);

  const dragAfter = moveHomeSiteRelative(SAMPLE_SITES, initial, "a", "c", "after")!;
  expect(dragAfter.order).toEqual(["b", "c", "a", "d"]);

  const dragUpBefore = moveHomeSiteRelative(SAMPLE_SITES, initial, "c", "a", "before")!;
  expect(dragUpBefore.order).toEqual(["c", "a", "b", "d"]);

  const dragUpAfter = moveHomeSiteRelative(SAMPLE_SITES, initial, "c", "a", "after")!;
  expect(dragUpAfter.order).toEqual(["a", "c", "b", "d"]);

  // No-op drop returns null
  expect(moveHomeSiteRelative(SAMPLE_SITES, initial, "a", "b", "before")).toBe(null);

  // Hiding down to 1 visible site succeeds; hiding the last visible site returns null
  let prefs = setHomeSiteVisible(SAMPLE_SITES, initial, "a", false)!;
  prefs = setHomeSiteVisible(SAMPLE_SITES, prefs, "b", false)!;
  prefs = setHomeSiteVisible(SAMPLE_SITES, prefs, "c", false)!;
  expect(prefs.hidden).toEqual(["a", "b", "c"]);
  expect(setHomeSiteVisible(SAMPLE_SITES, prefs, "d", false)).toBe(null);

  // Re-enabling a hidden site works
  const shownAgain = setHomeSiteVisible(SAMPLE_SITES, prefs, "b", true)!;
  expect(shownAgain.hidden).toEqual(["a", "c"]);
});

test("home site preferences persist to SQLite, survive backup roundtrip, and support reset + undo snapshot", async () => {
  const original = await Db.getSetting("home_site_preferences");
  try {
    const custom = { order: ["pixiv", "mangacopy"], hidden: ["ao3"] };
    await saveHomeSitePreferences(custom);
    await loadHomeSitePreferences();
    expect(homeSitePreferences()).toEqual(custom);

    const backup = await exportBackupJson();
    const snapshot = await resetHomeSitePreferences();
    expect(snapshot).toEqual(custom);
    expect(homeSitePreferences()).toEqual({ order: [], hidden: [] });

    // Undo via saved snapshot
    await saveHomeSitePreferences(snapshot);
    await loadHomeSitePreferences();
    expect(homeSitePreferences()).toEqual(custom);

    // Backup roundtrip: exported JSON contains home_site_preferences and importing restores it.
    const parsedBackup = JSON.parse(backup) as {
      kv_settings: Array<{ key: string; value_json: string; updated_at: number }>;
    };
    const exportedEntry = parsedBackup.kv_settings.find((row) => row.key === "home_site_preferences");
    expect(exportedEntry).not.toBe(undefined);
    expect(JSON.parse(exportedEntry!.value_json)).toEqual(custom);

    await resetHomeSitePreferences();
    exportedEntry!.updated_at = Date.now() + 1000;
    await importBackupJson(JSON.stringify(parsedBackup));
    expect(homeSitePreferences()).toEqual(custom);
  } finally {
    await Db.setSetting("home_site_preferences", original ?? JSON.stringify({ order: [], hidden: [] }));
    await loadHomeSitePreferences();
  }
});
