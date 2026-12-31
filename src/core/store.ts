import { batch, signal } from "nsh";
import {
  clearResolvedImageCache,
  Db,
  Downloads,
  Http,
  ImageCache,
  type BackupImportResult,
  type DownloadAssetInput,
  type DownloadTaskRow,
  type HistoryRow,
  type LibraryRow,
} from "./bridge";
import {
  DEFAULT_HOME_SITE_PREFERENCES,
  DEFAULT_READER_SETTINGS,
  type DownloadStatus,
  type DownloadTask,
  type HomeSitePreferences,
  type LibraryEntry,
  type MangaPreferences,
  type MediaItem,
  type MediaKind,
  type ReadHistoryEntry,
  type ReadPosition,
  type ReaderSettings,
} from "./types";

const READER_SETTINGS_KEY = "reader_settings";
const HOME_SITE_PREFERENCES_KEY = "home_site_preferences";
const IMAGE_CACHE_LIMIT_KEY = "image_cache_limit_bytes";
const SITE_CONCURRENCY_LIMIT_KEY = "http_max_concurrent_per_site";

/** Selectable per-site concurrent request limits (1..=12). */
export const SITE_CONCURRENCY_LEVELS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] as const;
export const DEFAULT_SITE_CONCURRENCY = 4;

/** Practical unlimited sentinel accepted by the native cache (Number.MAX_SAFE_INTEGER). */
export const UNLIMITED_IMAGE_CACHE_LIMIT = Number.MAX_SAFE_INTEGER;

/** Slider stops: disabled, 256 MB–8 GB, and unlimited. */
export const IMAGE_CACHE_LIMIT_LEVELS = [
  0,
  256 * 1024 * 1024,
  512 * 1024 * 1024,
  1024 * 1024 * 1024,
  2 * 1024 * 1024 * 1024,
  4 * 1024 * 1024 * 1024,
  8 * 1024 * 1024 * 1024,
  UNLIMITED_IMAGE_CACHE_LIMIT,
] as const;
export const DEFAULT_IMAGE_CACHE_LIMIT = IMAGE_CACHE_LIMIT_LEVELS[1];

const _library = signal<LibraryEntry[]>([]);
const _history = signal<ReadHistoryEntry[]>([]);
const _downloads = signal<DownloadTask[]>([]);
const _readerSettings = signal<ReaderSettings>({ ...DEFAULT_READER_SETTINGS });
const _homeSitePreferences = signal<HomeSitePreferences>({
  order: [...DEFAULT_HOME_SITE_PREFERENCES.order],
  hidden: [...DEFAULT_HOME_SITE_PREFERENCES.hidden],
});
const _imageCacheLimit = signal<number>(DEFAULT_IMAGE_CACHE_LIMIT);
const _siteConcurrencyLimit = signal<number>(DEFAULT_SITE_CONCURRENCY);
const _loaded = signal(false);

export function libraryEntries(): LibraryEntry[] {
  return _library();
}

export function historyEntries(): ReadHistoryEntry[] {
  return _history();
}

export function downloadTasks(): DownloadTask[] {
  return _downloads();
}

export function readerSettings(): ReaderSettings {
  return _readerSettings();
}

export function homeSitePreferences(): HomeSitePreferences {
  return _homeSitePreferences();
}

/** Existing backups encode the single-page direction in mangaMode. */
export function mangaPreferences(itemId: string): MangaPreferences {
  const settings = readerSettings();
  const saved = settings.mangaByItem?.[itemId];
  if (saved && (saved.mode === "webtoon" || saved.mode === "single" || saved.mode === "double") &&
      typeof saved.rtl === "boolean" && typeof saved.offset === "boolean") return saved;
  const mode = settings.mangaMode;
  return {
    mode: mode === "single-rtl" || mode === "single-ltr" ? "single" : mode === "double" ? "double" : "webtoon",
    rtl: mode === "single-rtl" || (mode !== "single-ltr" && settings.mangaRtl === true),
    offset: settings.mangaOffset === true,
  };
}

/** Pass null only for the explicit “set as default” command. */
export async function saveMangaPreferences(itemId: string | null, prefs: MangaPreferences): Promise<void> {
  if (itemId === null) {
    return updateReaderSettings({
      mangaMode: prefs.mode === "single" ? (prefs.rtl ? "single-rtl" : "single-ltr") : prefs.mode,
      mangaRtl: prefs.rtl,
      mangaOffset: prefs.offset,
    });
  }
  const byItem = readerSettings().mangaByItem;
  const saved = byItem?.[itemId];
  if (saved?.mode === prefs.mode && saved.rtl === prefs.rtl && saved.offset === prefs.offset) return;
  return updateReaderSettings({ mangaByItem: { ...byItem, [itemId]: prefs } });
}

/** The gesture hint is shared by all works, not repeated per chapter. */
export function consumeMangaHint(): boolean {
  if (readerSettings().mangaHintSeen === true) return false;
  void updateReaderSettings({ mangaHintSeen: true }).catch(() => undefined);
  return true;
}

export function imageCacheLimitBytes(): number {
  return _imageCacheLimit();
}

export function siteConcurrencyLimit(): number {
  return _siteConcurrencyLimit();
}

export function isStoreLoaded(): boolean {
  return _loaded();
}

export function isMediaInLibrary(mediaId: string): boolean {
  return _library().some((entry) => entry.mediaId === mediaId);
}

export function findHistoryForMedia(mediaId: string): ReadHistoryEntry | undefined {
  return _history().find((entry) => entry.mediaId === mediaId);
}

function parseMediaJson(raw: string | null | undefined): MediaItem | undefined {
  if (!raw) return undefined;
  try {
    return JSON.parse(raw) as MediaItem;
  } catch {
    return undefined;
  }
}

function parsePositionJson(raw: string): ReadPosition {
  try {
    return JSON.parse(raw) as ReadPosition;
  } catch {
    return { kind: "manga", page: 0, total: 0 };
  }
}

function mapLibraryRow(row: LibraryRow): LibraryEntry {
  return {
    mediaId: row.mediaId,
    category: row.category,
    addedAt: row.addedAt,
    updatedAt: row.updatedAt,
    item: parseMediaJson(row.mediaJson),
  };
}

function mapHistoryRow(row: HistoryRow): ReadHistoryEntry {
  return {
    mediaId: row.mediaId,
    chapterId: row.chapterId ?? undefined,
    chapterTitle: row.chapterTitle ?? undefined,
    position: parsePositionJson(row.positionJson),
    lastReadAt: row.lastReadAt,
    updatedAt: row.updatedAt,
    item: parseMediaJson(row.mediaJson),
  };
}

function mapDownloadRow(row: DownloadTaskRow): DownloadTask {
  return {
    id: row.id,
    mediaId: row.mediaId,
    kind: row.kind as MediaKind,
    title: row.title,
    status: row.status as DownloadStatus,
    progress: row.progress,
    total: row.total,
    localDir: row.localDir ?? undefined,
    errorMsg: row.errorMsg ?? undefined,
    updatedAt: row.updatedAt,
    chapterId: row.chapterId ?? undefined,
    chapterExternalId: row.chapterExternalId ?? undefined,
    chapterIndex: row.chapterIndex ?? 0,
    byteSize: row.byteSize ?? 0,
    payloadJson: row.payloadJson ?? undefined,
  };
}

function normalizeStringList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item === "string" && item.length > 0 && !seen.has(item)) {
      seen.add(item);
      out.push(item);
    }
  }
  return out;
}

function parseHomeSitePreferences(raw: string | null | undefined): HomeSitePreferences {
  if (!raw) return { order: [], hidden: [] };
  try {
    const parsed = JSON.parse(raw) as Partial<HomeSitePreferences>;
    return {
      order: normalizeStringList(parsed.order),
      hidden: normalizeStringList(parsed.hidden),
    };
  } catch {
    return { order: [], hidden: [] };
  }
}

export async function loadHomeSitePreferences(): Promise<void> {
  const raw = await Db.getSetting(HOME_SITE_PREFERENCES_KEY);
  _homeSitePreferences.set(parseHomeSitePreferences(raw));
}

/** Startup can wait for reading preferences without waiting for the library and history. */
export async function loadReaderSettings(): Promise<void> {
  const raw = await Db.getSetting(READER_SETTINGS_KEY);
  let settings: ReaderSettings = { ...DEFAULT_READER_SETTINGS };
  if (raw) {
    try {
      settings = { ...settings, ...(JSON.parse(raw) as Partial<ReaderSettings>) };
    } catch {
      // Keep defaults on corrupted JSON.
    }
  }
  _readerSettings.set(settings);
}

export async function refreshStore(
  settingsReady = loadReaderSettings(),
  homeSitePrefsReady = loadHomeSitePreferences(),
): Promise<void> {
  const [libRows, histRows, dlRows, rawCacheLimit, rawSiteConcurrency] =
    await Promise.all([
      Db.listLibrary(undefined),
      Db.listHistory(undefined, 200),
      Downloads.list(),
      Db.getSetting(IMAGE_CACHE_LIMIT_KEY),
      Db.getSetting(SITE_CONCURRENCY_LIMIT_KEY),
      settingsReady,
      homeSitePrefsReady,
    ]);

  const cacheLimit =
    !rawCacheLimit
      ? DEFAULT_IMAGE_CACHE_LIMIT
      : rawCacheLimit === "unlimited"
        ? UNLIMITED_IMAGE_CACHE_LIMIT
        : IMAGE_CACHE_LIMIT_LEVELS.find((value) => value === Number(rawCacheLimit))
          ?? DEFAULT_IMAGE_CACHE_LIMIT;

  const siteConcurrency =
    !rawSiteConcurrency
      ? DEFAULT_SITE_CONCURRENCY
      : SITE_CONCURRENCY_LEVELS.find((value) => value === Number(rawSiteConcurrency))
        ?? DEFAULT_SITE_CONCURRENCY;

  batch(() => {
    _library.set(libRows.map(mapLibraryRow));
    _history.set(histRows.map(mapHistoryRow));
    _downloads.set(dlRows.map(mapDownloadRow));
    _imageCacheLimit.set(cacheLimit);
    _siteConcurrencyLimit.set(siteConcurrency);
    _loaded.set(true);
  });
  void ImageCache.setLimit({ maxBytes: cacheLimit }).catch(() => undefined);
  void Http.setMaxConcurrentPerSite(siteConcurrency).catch(() => undefined);
}

export async function setSiteConcurrencyLimit(limit: number): Promise<void> {
  if (!SITE_CONCURRENCY_LEVELS.some((value) => value === limit)) {
    throw new Error("Unsupported site concurrency limit");
  }
  await Db.setSetting(SITE_CONCURRENCY_LIMIT_KEY, String(limit));
  await Http.setMaxConcurrentPerSite(limit);
  _siteConcurrencyLimit.set(limit);
}

export async function setImageCacheLimit(bytes: number): Promise<void> {
  if (!IMAGE_CACHE_LIMIT_LEVELS.some((value) => value === bytes)) {
    throw new Error("Unsupported image cache limit");
  }
  const stored = bytes === UNLIMITED_IMAGE_CACHE_LIMIT ? "unlimited" : String(bytes);
  await Db.setSetting(IMAGE_CACHE_LIMIT_KEY, stored);
  await ImageCache.setLimit({ maxBytes: bytes });
  if (bytes === 0) {
    clearResolvedImageCache();
  }
  _imageCacheLimit.set(bytes);
}

export async function cacheMediaItem(item: MediaItem): Promise<void> {
  await Db.upsertMedia(JSON.stringify(item));
}

export async function toggleLibraryItem(item: MediaItem, category = "default"): Promise<boolean> {
  await Db.upsertMedia(JSON.stringify(item));
  const currentlySaved = isMediaInLibrary(item.id);
  if (currentlySaved) {
    await Db.removeFromLibrary(item.id);
  } else {
    await Db.addToLibrary(item.id, category);
  }
  const rows = await Db.listLibrary(undefined);
  _library.set(rows.map(mapLibraryRow));
  return !currentlySaved;
}

export async function recordReadHistory(params: {
  item: MediaItem;
  position: ReadPosition;
  chapterId?: string;
  chapterTitle?: string;
}): Promise<void> {
  await Db.upsertMedia(JSON.stringify(params.item));
  await Db.saveHistory({
    mediaId: params.item.id,
    chapterId: params.chapterId ?? null,
    chapterTitle: params.chapterTitle ?? null,
    positionJson: JSON.stringify(params.position),
    lastReadAt: Date.now(),
  });
  const rows = await Db.listHistory(undefined, 200);
  _history.set(rows.map(mapHistoryRow));
}

export async function removeHistoryEntry(mediaId: string): Promise<void> {
  await Db.removeHistory(mediaId);
  _history.update((list) => list.filter((entry) => entry.mediaId !== mediaId));
}

export async function clearReadHistory(): Promise<void> {
  await Db.clearHistory();
  _history.set([]);
}

// Serialize writes so rapid drags, taps, or reset+undo cannot finish out of order.
let homeSitePrefsWrite = Promise.resolve();

export async function saveHomeSitePreferences(next: HomeSitePreferences): Promise<void> {
  const normalized: HomeSitePreferences = {
    order: normalizeStringList(next.order),
    hidden: normalizeStringList(next.hidden),
  };
  _homeSitePreferences.set(normalized);
  const write = homeSitePrefsWrite.then(() =>
    Db.setSetting(HOME_SITE_PREFERENCES_KEY, JSON.stringify(normalized)),
  );
  homeSitePrefsWrite = write.catch(() => undefined);
  await write;
}

export async function resetHomeSitePreferences(): Promise<HomeSitePreferences> {
  const current = _homeSitePreferences();
  const snapshot: HomeSitePreferences = {
    order: [...current.order],
    hidden: [...current.hidden],
  };
  await saveHomeSitePreferences({ order: [], hidden: [] });
  return snapshot;
}

// A hint and a work's initial preferences can be saved on the same turn.
// Serialize writes so a late older snapshot cannot replace the latest one.
let settingsWrite = Promise.resolve();

export async function updateReaderSettings(patch: Partial<ReaderSettings>): Promise<void> {
  const next: ReaderSettings = { ..._readerSettings(), ...patch };
  _readerSettings.set(next);
  const write = settingsWrite.then(() => Db.setSetting(READER_SETTINGS_KEY, JSON.stringify(next)));
  settingsWrite = write.catch(() => undefined);
  await write;
}

export async function enqueueDownloadTask(params: {
  id: string;
  mediaId: string;
  kind: MediaKind;
  title: string;
  assets: DownloadAssetInput[];
}): Promise<DownloadTask> {
  const row = await Downloads.enqueue(params);
  const rows = await Downloads.list();
  _downloads.set(rows.map(mapDownloadRow));
  return mapDownloadRow(row);
}

export async function pauseDownloadTask(id: string): Promise<void> {
  await Downloads.pause(id);
  const rows = await Downloads.list();
  _downloads.set(rows.map(mapDownloadRow));
}

export async function removeDownloadTask(id: string): Promise<void> {
  await Downloads.remove(id);
  _downloads.update((list) => list.filter((task) => task.id !== id));
}

function downloadListUnchanged(prev: readonly DownloadTask[], next: readonly DownloadTask[]): boolean {
  if (prev.length !== next.length) return false;
  for (let i = 0; i < prev.length; i++) {
    const a = prev[i];
    const b = next[i];
    if (
      a.id !== b.id ||
      a.status !== b.status ||
      a.progress !== b.progress ||
      a.total !== b.total ||
      a.byteSize !== b.byteSize ||
      a.updatedAt !== b.updatedAt ||
      a.errorMsg !== b.errorMsg
    ) {
      return false;
    }
  }
  return true;
}

export async function refreshDownloadTasks(): Promise<void> {
  const rows = await Downloads.list();
  const mapped = rows.map(mapDownloadRow);
  if (!downloadListUnchanged(_downloads(), mapped)) {
    _downloads.set(mapped);
  }
}

export async function getCachedMediaItem(mediaId: string): Promise<MediaItem | undefined> {
  const inLib = _library().find((e) => e.mediaId === mediaId)?.item;
  if (inLib) return inLib;
  const inHist = _history().find((e) => e.mediaId === mediaId)?.item;
  if (inHist) return inHist;
  const raw = await Db.getMedia(mediaId);
  return parseMediaJson(raw);
}

export async function exportBackupJson(): Promise<string> {
  return Db.exportBackupJson();
}

export async function importBackupJson(rawJson: string): Promise<BackupImportResult> {
  const result = await Db.importBackupJson(rawJson);
  await refreshStore();
  return result;
}
