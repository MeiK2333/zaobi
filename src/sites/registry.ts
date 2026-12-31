import type { HomeSitePreferences } from "../core/types";
import { listSources } from "../sources/registry";

/** Navigation groups only. Persisted media IDs always use the original source ID. */
export interface Site {
  id: string;
  name: string;
  sourceIds: readonly string[];
}

export interface ResolvedHomeSite {
  site: Site;
  hidden: boolean;
}

/**
 * Latin names sort by their own letters; Chinese brand names sort by pinyin.
 * Intl.Collator has no pinyin data in the NSH runtime, so keep the keys here.
 */
const SITE_SORT_KEYS: Record<string, string> = {
  ao3: "archive of our own",
  asianfanfics: "asianfanfics",
  banshanren: "banshanren",
  biquge365: "biquge365",
  d8zw: "dibazhongwenwang",
  dingdian_xiaoshuo: "dingdianxiaoshuowang",
  dushu96: "96dushu",
  ehentai: "e-hentai",
  jm: "jm",
  mangacopy: "kaobeimanhua",
  manhuagui: "manhuagui",
  manhuabika: "bikamanhua",
  nhentai: "nhentai",
  pixiv: "pixiv",
  royalroad: "royal road",
  wuxiaworld: "wuxiaworld",
  xbiquge_info: "xinbiquge",
};

function siteSortKey(site: Site): string {
  return (SITE_SORT_KEYS[site.id] ?? site.name).toLowerCase();
}

export function listSites(): Site[] {
  const sites = new Map<string, Site>();
  for (const source of listSources()) {
    const id = source.id === "pixiv-novel" ? "pixiv" : source.id;
    const existing = sites.get(id);
    sites.set(id, {
      id,
      name: existing?.name ?? source.name,
      sourceIds: [...(existing?.sourceIds ?? []), source.id],
    });
  }
  return [...sites.values()].sort((a, b) => {
    const keyA = siteSortKey(a);
    const keyB = siteSortKey(b);
    return keyA < keyB ? -1 : keyA > keyB ? 1 : a.id.localeCompare(b.id);
  });
}

/** Merge persisted order/visibility with the current built-in sites. */
export function resolveHomeSites(
  allSites: readonly Site[],
  prefs: HomeSitePreferences,
): ResolvedHomeSite[] {
  const byId = new Map<string, Site>();
  for (const site of allSites) {
    byId.set(site.id, site);
  }

  const ordered: Site[] = [];
  const seen = new Set<string>();
  for (const id of prefs.order) {
    const site = byId.get(id);
    if (site && !seen.has(id)) {
      ordered.push(site);
      seen.add(id);
    }
  }
  // Newly added built-in sites are appended at the end in default order and visible by default.
  for (const site of allSites) {
    if (!seen.has(site.id)) {
      ordered.push(site);
      seen.add(site.id);
    }
  }

  const hiddenSet = new Set(prefs.hidden.filter((id) => byId.has(id)));
  if (ordered.length > 0 && hiddenSet.size >= ordered.length) {
    hiddenSet.delete(ordered[0].id);
  }

  return ordered.map((site) => ({
    site,
    hidden: hiddenSet.has(site.id),
  }));
}

export function isDefaultHomeSitePreferences(
  allSites: readonly Site[],
  prefs: HomeSitePreferences,
): boolean {
  const resolved = resolveHomeSites(allSites, prefs);
  if (resolved.some((entry) => entry.hidden)) return false;
  if (resolved.length !== allSites.length) return false;
  for (let i = 0; i < allSites.length; i++) {
    if (resolved[i].site.id !== allSites[i].id) return false;
  }
  return true;
}

export function moveHomeSiteByOffset(
  allSites: readonly Site[],
  prefs: HomeSitePreferences,
  siteId: string,
  delta: -1 | 1,
): HomeSitePreferences | null {
  const resolved = resolveHomeSites(allSites, prefs);
  const order = resolved.map((entry) => entry.site.id);
  const index = order.indexOf(siteId);
  const nextIndex = index + delta;
  if (index < 0 || nextIndex < 0 || nextIndex >= order.length) return null;
  const [moved] = order.splice(index, 1);
  order.splice(nextIndex, 0, moved);
  return {
    order,
    hidden: resolved.filter((entry) => entry.hidden).map((entry) => entry.site.id),
  };
}

export function moveHomeSiteRelative(
  allSites: readonly Site[],
  prefs: HomeSitePreferences,
  draggedId: string,
  targetId: string,
  position: "before" | "after",
): HomeSitePreferences | null {
  if (draggedId === targetId) return null;
  const resolved = resolveHomeSites(allSites, prefs);
  const currentOrder = resolved.map((entry) => entry.site.id);
  if (!currentOrder.includes(draggedId) || !currentOrder.includes(targetId)) return null;

  const nextOrder = currentOrder.filter((id) => id !== draggedId);
  const targetIndex = nextOrder.indexOf(targetId);
  const insertIndex = position === "before" ? targetIndex : targetIndex + 1;
  nextOrder.splice(insertIndex, 0, draggedId);

  let changed = false;
  for (let i = 0; i < currentOrder.length; i++) {
    if (currentOrder[i] !== nextOrder[i]) {
      changed = true;
      break;
    }
  }
  if (!changed) return null;

  return {
    order: nextOrder,
    hidden: resolved.filter((entry) => entry.hidden).map((entry) => entry.site.id),
  };
}

/** Toggle one site's visibility; returns null when trying to hide the last visible site. */
export function setHomeSiteVisible(
  allSites: readonly Site[],
  prefs: HomeSitePreferences,
  siteId: string,
  visible: boolean,
): HomeSitePreferences | null {
  const resolved = resolveHomeSites(allSites, prefs);
  const target = resolved.find((entry) => entry.site.id === siteId);
  if (!target) return null;
  if (target.hidden === !visible) return null;

  const visibleCount = resolved.filter((entry) => !entry.hidden).length;
  if (!visible && visibleCount <= 1) return null;

  const nextHidden = new Set(resolved.filter((entry) => entry.hidden).map((entry) => entry.site.id));
  if (visible) {
    nextHidden.delete(siteId);
  } else {
    nextHidden.add(siteId);
  }

  return {
    order: resolved.map((entry) => entry.site.id),
    hidden: [...nextHidden],
  };
}
