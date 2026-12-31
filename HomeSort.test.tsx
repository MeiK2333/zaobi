import { expect, open, test } from "nsh/test";
import { Db } from "./src/core/bridge";
import { loadHomeSitePreferences, saveHomeSitePreferences } from "./src/core/store";
import { listSites } from "./src/sites/registry";

test("HomePage edit mode reorders, hides, resets with undo toast, and persists site preferences", async () => {
  const original = await Db.getSetting("home_site_preferences");
  try {
    await saveHomeSitePreferences({ order: [], hidden: [] });
    const sites = listSites();
    const first = sites[0];
    const second = sites[1];

    const app = await open("./test/home_sort.fixture.tsx", { locale: "zh-CN", width: 900, height: 844 });

    // Normal mode shows the first two sites in default order and the Edit button.
    expect(app.layout(`id:site-${first.id}`)).not.toBe(null);
    expect(app.layout(`id:site-${second.id}`)).not.toBe(null);
    expect(app.texts().indexOf(first.name)).toBeLessThan(app.texts().indexOf(second.name));

    // Enter edit mode.
    await app.press("role:button[编辑]");
    expect(app.layout("id:home-sort-list")).not.toBe(null);

    // Move the second site up to the first position.
    await app.press(`id:site-move-up-${second.id}`);
    expect(app.texts().indexOf(second.name)).toBeLessThan(app.texts().indexOf(first.name));

    // Hide the first site (now at index 1).
    await app.press(`id:site-visible-${first.id}`);

    // Exit edit mode and verify the hidden site is absent from the Home grid.
    await app.press("role:button[完成]");
    expect(app.layout(`id:site-${first.id}`)).toBe(null);
    expect(app.layout(`id:site-${second.id}`)).not.toBe(null);

    // Re-enter edit mode and click Reset -> restores all sites and shows Undo toast.
    await app.press("role:button[编辑]");
    await app.press("role:button[恢复默认]");
    expect(app.layout("id:home-reset-toast")).not.toBe(null);
    expect(app.texts().indexOf(first.name)).toBeLessThan(app.texts().indexOf(second.name));

    // Click Undo in the Toast -> restores custom order and hidden state.
    await app.press("id:home-undo-reset");
    await app.press("role:button[完成]");
    expect(app.layout(`id:site-${first.id}`)).toBe(null);

    // Reset again without undo -> first site is visible on Home again in default order.
    await app.press("role:button[编辑]");
    await app.press("role:button[恢复默认]");
    await app.press("role:button[完成]");
    expect(app.layout(`id:site-${first.id}`)).not.toBe(null);
    expect(app.texts().indexOf(first.name)).toBeLessThan(app.texts().indexOf(second.name));
  } finally {
    await Db.setSetting("home_site_preferences", original ?? JSON.stringify({ order: [], hidden: [] }));
    await loadHomeSitePreferences();
  }
});
