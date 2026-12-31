import {
  Db,
  Downloads,
  type DownloadTaskInput,
} from "./bridge";
import { isAdultContentConfirmed } from "./adultContent";
import { requestErrorMessage } from "./errors";
import {
  downloadTasks,
  getCachedMediaItem,
  refreshDownloadTasks,
} from "./store";
import type {
  Chapter,
  DetailSnapshot,
  DownloadedWorkGroup,
  DownloadTask,
  ImageAsset,
  MediaItem,
  NovelBlock,
  OfflineImageManifest,
} from "./types";
import { rewritePixivImageUrl } from "../sources/pixivImage";
import { getSource } from "../sources/registry";

const MAX_RETRIES = 2;
const RETRY_DELAY_MS = 600;
const PROGRESS_POLL_MS = 400;

let queueRunning = false;
let queueWakeRequested = false;

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export function illustrationTaskId(mediaId: string, index: number): string {
  return `${mediaId}:img:${index}`;
}

export function isTaskCompleted(taskId: string): boolean {
  return downloadTasks().some((task) => task.id === taskId && task.status === "completed");
}

export function isMediaDownloaded(mediaId: string): boolean {
  return downloadTasks().some((task) => task.mediaId === mediaId && task.status === "completed");
}

export function downloadedMediaIdSet(): Set<string> {
  const set = new Set<string>();
  for (const task of downloadTasks()) {
    if (task.status === "completed") {
      set.add(task.mediaId);
    }
  }
  return set;
}

export function completedTaskIdsForMedia(mediaId: string): Set<string> {
  const set = new Set<string>();
  for (const task of downloadTasks()) {
    if (task.mediaId === mediaId && task.status === "completed") {
      set.add(task.id);
    }
  }
  return set;
}

export function tasksByIdForMedia(mediaId: string): Map<string, DownloadTask> {
  const map = new Map<string, DownloadTask>();
  for (const task of downloadTasks()) {
    if (task.mediaId === mediaId) {
      map.set(task.id, task);
    }
  }
  return map;
}

export function activeDownloadCount(): number {
  let count = 0;
  for (const task of downloadTasks()) {
    if (task.status === "queued" || task.status === "downloading") {
      count += 1;
    }
  }
  return count;
}

export function totalDownloadedBytes(): number {
  let total = 0;
  for (const task of downloadTasks()) {
    if (task.status === "completed") {
      total += task.byteSize;
    }
  }
  return total;
}

export function groupDownloadsByWork(
  tasks: readonly DownloadTask[],
  mediaById: ReadonlyMap<string, MediaItem>,
  coversById?: ReadonlyMap<string, string>,
): DownloadedWorkGroup[] {
  const groups = new Map<string, DownloadedWorkGroup>();
  for (const task of tasks) {
    let group = groups.get(task.mediaId);
    if (!group) {
      const item = mediaById.get(task.mediaId);
      const fallbackTitle = task.title.includes(" · ")
        ? task.title.split(" · ")[0]
        : task.title;
      group = {
        mediaId: task.mediaId,
        kind: item?.kind ?? task.kind,
        title: item?.title ?? fallbackTitle,
        item,
        coverUrl: coversById?.get(task.mediaId) ?? item?.coverUrl,
        tasks: [],
        queueTasks: [],
        completedCount: 0,
        totalCount: 0,
        activeCount: 0,
        pausedCount: 0,
        failedCount: 0,
        currentTask: undefined,
        totalBytes: 0,
        latestUpdatedAt: task.updatedAt,
      };
      groups.set(task.mediaId, group);
    }
    group.totalCount += 1;
    if (task.status === "completed") {
      group.tasks.push(task);
      group.completedCount += 1;
      group.totalBytes += task.byteSize;
    } else {
      group.queueTasks.push(task);
      if (task.status === "downloading" || task.status === "queued") {
        group.activeCount += 1;
        if (
          !group.currentTask ||
          (task.status === "downloading" && group.currentTask.status !== "downloading")
        ) {
          group.currentTask = task;
        }
      } else if (task.status === "paused") {
        group.pausedCount += 1;
      } else if (task.status === "failed") {
        group.failedCount += 1;
      }
    }
    if (task.updatedAt > group.latestUpdatedAt) {
      group.latestUpdatedAt = task.updatedAt;
    }
  }
  const queueOrder: Record<DownloadTask["status"], number> = {
    downloading: 0,
    queued: 1,
    paused: 2,
    failed: 3,
    completed: 4,
  };
  for (const group of groups.values()) {
    group.tasks.sort((a, b) => a.chapterIndex - b.chapterIndex);
    group.queueTasks.sort(
      (a, b) => queueOrder[a.status] - queueOrder[b.status] || a.chapterIndex - b.chapterIndex,
    );
  }
  return Array.from(groups.values());
}

export function groupCompletedDownloadsByWork(
  tasks: readonly DownloadTask[],
  mediaById: ReadonlyMap<string, MediaItem>,
  coversById?: ReadonlyMap<string, string>,
): DownloadedWorkGroup[] {
  return groupDownloadsByWork(tasks, mediaById, coversById).filter(
    (group) => group.completedCount > 0,
  );
}

/** Persist metadata + chapters/images snapshot in SQLite for offline detail viewing. */
export async function saveDetailSnapshot(
  item: MediaItem,
  chapters?: Chapter[],
  images?: ImageAsset[],
): Promise<void> {
  await Db.saveDetailSnapshot({
    mediaId: item.id,
    itemJson: JSON.stringify(item),
    chaptersJson: chapters ? JSON.stringify(chapters) : null,
    imagesJson: images ? JSON.stringify(images) : null,
  });
}

/** Load a previously saved detail snapshot from SQLite. */
export async function loadDetailSnapshot(mediaId: string): Promise<DetailSnapshot | null> {
  const row = await Db.getDetailSnapshot(mediaId);
  if (!row) return null;
  let item: MediaItem | undefined;
  let chapters: Chapter[] | undefined;
  let images: ImageAsset[] | undefined;
  if (row.itemJson) {
    try {
      item = JSON.parse(row.itemJson) as MediaItem;
    } catch {
      item = undefined;
    }
  }
  if (row.chaptersJson) {
    try {
      chapters = JSON.parse(row.chaptersJson) as Chapter[];
    } catch {
      chapters = undefined;
    }
  }
  if (row.imagesJson) {
    try {
      images = JSON.parse(row.imagesJson) as ImageAsset[];
    } catch {
      images = undefined;
    }
  }
  return {
    mediaId: row.mediaId,
    item,
    chapters,
    images,
    updatedAt: row.updatedAt,
  };
}

export async function getOfflineCoverUrl(mediaId: string): Promise<string | null> {
  try {
    return (await Downloads.getCover(mediaId)) ?? null;
  } catch {
    return null;
  }
}

export async function ensureOfflineCover(item: MediaItem): Promise<string | null> {
  if (!item.coverUrl) return null;
  try {
    const url = rewritePixivImageUrl(item.coverUrl);
    return (
      (await Downloads.cacheCover({
        mediaId: item.id,
        url,
        referer: item.coverReferer ?? null,
      })) ?? null
    );
  } catch {
    return null;
  }
}

/** Load offline manga pages for a completed chapter download, or null if not downloaded. */
export async function loadOfflineMangaPages(chapterId: string): Promise<ImageAsset[] | null> {
  try {
    const raw = await Downloads.readContent(chapterId);
    if (!raw) return null;
    const manifest = JSON.parse(raw) as OfflineImageManifest;
    if (!Array.isArray(manifest.pages) || manifest.pages.length === 0) return null;
    return manifest.pages.map((page) => ({
      url: page.fileUrl,
      width: page.width || undefined,
      height: page.height || undefined,
    }));
  } catch {
    return null;
  }
}

/** Load offline novel blocks for a completed chapter download, or null if not downloaded. */
export async function loadOfflineNovelBlocks(chapterId: string): Promise<NovelBlock[] | null> {
  try {
    const raw = await Downloads.readContent(chapterId);
    if (!raw) return null;
    const blocks = JSON.parse(raw) as NovelBlock[];
    if (!Array.isArray(blocks) || blocks.length === 0) return null;
    return blocks;
  } catch {
    return null;
  }
}

/** Replace any downloaded illustration images with local file:// URLs so offline viewing works immediately. */
export async function applyOfflineIllustrationOverrides(
  mediaId: string,
  images: ImageAsset[],
): Promise<ImageAsset[]> {
  if (images.length === 0) return images;
  const completed = completedTaskIdsForMedia(mediaId);
  if (completed.size === 0) return images;

  // Support legacy whole-work illustration task ID (`mediaId`) as fallback.
  let legacyPages: OfflineImageManifest["pages"] | null = null;
  if (completed.has(mediaId)) {
    try {
      const raw = await Downloads.readContent(mediaId);
      if (raw) {
        const parsed = JSON.parse(raw) as OfflineImageManifest;
        if (Array.isArray(parsed.pages)) legacyPages = parsed.pages;
      }
    } catch {
      legacyPages = null;
    }
  }

  return Promise.all(
    images.map(async (img, idx) => {
      const perImageId = illustrationTaskId(mediaId, idx);
      if (completed.has(perImageId)) {
        try {
          const raw = await Downloads.readContent(perImageId);
          if (raw) {
            const parsed = JSON.parse(raw) as OfflineImageManifest;
            const page = parsed.pages?.[0];
            if (page?.fileUrl) {
              return {
                ...img,
                url: page.fileUrl,
                thumbUrl: page.fileUrl,
                originalUrl: page.fileUrl,
                width: page.width || img.width,
                height: page.height || img.height,
              };
            }
          }
        } catch {
          // Fall through to legacy or remote URL.
        }
      }
      const legacy = legacyPages?.[idx];
      if (legacy?.fileUrl) {
        return {
          ...img,
          url: legacy.fileUrl,
          thumbUrl: legacy.fileUrl,
          originalUrl: legacy.fileUrl,
          width: legacy.width || img.width,
          height: legacy.height || img.height,
        };
      }
      return img;
    }),
  );
}

/** Queue selected manga or novel chapters for lazy two-phase offline download. */
export async function queueChaptersDownload(
  item: MediaItem,
  selectedChapters: Chapter[],
  allChapters?: Chapter[],
): Promise<number> {
  if (selectedChapters.length === 0) return 0;
  await saveDetailSnapshot(item, allChapters ?? selectedChapters, undefined);
  void ensureOfflineCover(item);

  const inputs: DownloadTaskInput[] = selectedChapters.map((ch) => ({
    id: ch.id,
    mediaId: item.id,
    kind: item.kind,
    title: `${item.title} · ${ch.title}`,
    chapterId: ch.id,
    chapterExternalId: ch.externalId,
    chapterIndex: ch.index,
    payloadJson: JSON.stringify({
      sourceId: item.sourceId,
      coverReferer: item.coverReferer,
      chapter: ch,
    }),
  }));

  await Downloads.upsertTasks(inputs);
  await refreshDownloadTasks();
  void pumpDownloadQueue();
  return inputs.length;
}

/** Queue all or selected images of an illustration work (defaults to original quality). */
export async function queueIllustrationDownload(
  item: MediaItem,
  allImages: ImageAsset[],
  selectedIndices?: number[],
): Promise<number> {
  const indices = selectedIndices
    ? selectedIndices.filter((i) => i >= 0 && i < allImages.length)
    : allImages.map((_, i) => i);
  if (indices.length === 0) return 0;

  await saveDetailSnapshot(item, undefined, allImages);
  void ensureOfflineCover(item);

  const inputs: DownloadTaskInput[] = indices.map((idx) => {
    const asset = allImages[idx];
    return {
      id: illustrationTaskId(item.id, idx),
      mediaId: item.id,
      kind: "illustration",
      title: allImages.length > 1 ? `${item.title} · #${idx + 1}` : item.title,
      chapterId: illustrationTaskId(item.id, idx),
      chapterExternalId: String(idx),
      chapterIndex: idx,
      payloadJson: JSON.stringify({
        sourceId: item.sourceId,
        coverReferer: item.coverReferer,
        asset,
      }),
    };
  });

  await Downloads.upsertTasks(inputs);
  await refreshDownloadTasks();
  void pumpDownloadQueue();
  return inputs.length;
}

interface ParsedTaskPayload {
  sourceId?: string;
  coverReferer?: string;
  chapter?: Chapter;
  asset?: ImageAsset;
}

function parseTaskPayload(raw?: string): ParsedTaskPayload {
  if (!raw) return {};
  try {
    return JSON.parse(raw) as ParsedTaskPayload;
  } catch {
    return {};
  }
}

async function isStillActiveTask(taskId: string): Promise<boolean> {
  const rows = await Downloads.list();
  const row = rows.find((r) => r.id === taskId);
  return Boolean(row && (row.status === "queued" || row.status === "downloading"));
}

async function runSingleTaskOnce(task: DownloadTask): Promise<"completed" | "paused"> {
  const payload = parseTaskPayload(task.payloadJson);
  const item = await getCachedMediaItem(task.mediaId);
  const sourceId = payload.sourceId ?? item?.sourceId ?? task.mediaId.split(":")[0];
  const referer = payload.coverReferer ?? item?.coverReferer;

  if (task.kind === "illustration") {
    const asset = payload.asset;
    if (!asset?.url) {
      throw new Error("Missing illustration asset metadata");
    }
    const resolvedUrl = rewritePixivImageUrl(asset.originalUrl ?? asset.url);
    const row = await Downloads.downloadAssets({
      id: task.id,
      mediaId: task.mediaId,
      kind: "illustration",
      title: task.title,
      assets: [
        {
          url: resolvedUrl,
          referer: asset.referer ?? referer ?? null,
          fileName: `${String(task.chapterIndex + 1).padStart(4, "0")}.jpg`,
        },
      ],
    });
    return row.status === "paused" ? "paused" : "completed";
  }

  const source = getSource(sourceId);
  const chapterExternalId = task.chapterExternalId ?? payload.chapter?.externalId;
  if (!source || !chapterExternalId) {
    throw new Error("Unsupported source or missing chapter ID");
  }

  if (task.kind === "manga") {
    if (!source.getMangaPages) {
      throw new Error("Source does not support manga pages");
    }
    await Downloads.updateStatus({
      id: task.id,
      status: "downloading",
      progress: 0,
      total: 0,
      errorMsg: null,
    });
    const pages = await source.getMangaPages(chapterExternalId);
    if (!(await isStillActiveTask(task.id))) return "paused";
    const row = await Downloads.downloadAssets({
      id: task.id,
      mediaId: task.mediaId,
      kind: "manga",
      title: task.title,
      assets: pages.map((page, idx) => ({
        url: rewritePixivImageUrl(page.url),
        referer: page.referer ?? referer ?? null,
        fileName: `${String(idx + 1).padStart(4, "0")}.jpg`,
      })),
    });
    return row.status === "paused" ? "paused" : "completed";
  }

  if (task.kind === "novel") {
    if (!source.getNovelContent) {
      throw new Error("Source does not support novel content");
    }
    await Downloads.updateStatus({
      id: task.id,
      status: "downloading",
      progress: 0,
      total: 1,
      errorMsg: null,
    });
    const blocks = await source.getNovelContent(chapterExternalId, {
      adultContentConfirmed: isAdultContentConfirmed(task.mediaId),
    });
    if (!(await isStillActiveTask(task.id))) return "paused";
    const normalizedBlocks: NovelBlock[] = blocks.map((block) =>
      block.type === "image"
        ? { ...block, url: rewritePixivImageUrl(block.url) }
        : block,
    );
    const row = await Downloads.saveNovelContent({
      id: task.id,
      mediaId: task.mediaId,
      title: task.title,
      blocksJson: JSON.stringify(normalizedBlocks),
      referer: referer ?? null,
    });
    return row.status === "paused" ? "paused" : "completed";
  }

  throw new Error(`Unsupported download kind: ${task.kind}`);
}

/** Singleton background queue pump: resolves and downloads one queued task at a time. */
export async function pumpDownloadQueue(): Promise<void> {
  if (queueRunning) {
    queueWakeRequested = true;
    return;
  }
  queueRunning = true;
  try {
    do {
      queueWakeRequested = false;
      while (true) {
        await refreshDownloadTasks();
        const queued = downloadTasks()
          .filter((task) => task.status === "queued")
          .sort((a, b) => a.chapterIndex - b.chapterIndex || a.updatedAt - b.updatedAt);
        const next = queued[0];
        if (!next) break;

        let pollTimer: ReturnType<typeof setInterval> | null = null;
        try {
          pollTimer = setInterval(() => {
            void refreshDownloadTasks().catch(() => undefined);
          }, PROGRESS_POLL_MS);

          let lastError: unknown = null;
          let finished = false;

          for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
            if (!(await isStillActiveTask(next.id))) {
              finished = true;
              break;
            }
            try {
              const outcome = await runSingleTaskOnce(next);
              if (outcome === "completed" || outcome === "paused") {
                finished = true;
                break;
              }
            } catch (err) {
              lastError = err;
              if (!(await isStillActiveTask(next.id))) {
                finished = true;
                break;
              }
              if (attempt < MAX_RETRIES) {
                await sleep(RETRY_DELAY_MS * (attempt + 1));
              }
            }
          }

          if (!finished && (await isStillActiveTask(next.id))) {
            await Downloads.updateStatus({
              id: next.id,
              status: "failed",
              progress: next.progress,
              total: next.total,
              errorMsg: requestErrorMessage(lastError),
            });
          }
        } finally {
          if (pollTimer !== null) clearInterval(pollTimer);
          await refreshDownloadTasks().catch(() => undefined);
        }
      }
    } while (queueWakeRequested);
  } finally {
    queueRunning = false;
  }
}

export async function pauseDownload(id: string): Promise<void> {
  await Downloads.pause(id);
  await refreshDownloadTasks();
}

export async function pauseAllDownloads(): Promise<void> {
  await Downloads.pauseAll();
  await refreshDownloadTasks();
}

export async function pauseMediaDownloads(mediaId: string): Promise<void> {
  const targets = downloadTasks().filter(
    (t) => t.mediaId === mediaId && (t.status === "queued" || t.status === "downloading"),
  );
  for (const task of targets) {
    await Downloads.pause(task.id);
  }
  await refreshDownloadTasks();
}

export async function resumeMediaDownloads(mediaId: string, includeFailed = false): Promise<void> {
  const targets = downloadTasks().filter(
    (t) =>
      t.mediaId === mediaId &&
      (t.status === "paused" || (includeFailed && t.status === "failed")),
  );
  for (const task of targets) {
    await Downloads.resume(task.id);
  }
  await refreshDownloadTasks();
  void pumpDownloadQueue();
}

export async function resumeDownload(id: string): Promise<void> {
  await Downloads.resume(id);
  await refreshDownloadTasks();
  void pumpDownloadQueue();
}

export async function resumeAllDownloads(includeFailed = false): Promise<void> {
  await Downloads.resumeAll(includeFailed);
  await refreshDownloadTasks();
  void pumpDownloadQueue();
}

export async function retryAllFailedDownloads(): Promise<void> {
  await resumeAllDownloads(true);
}

export async function removeDownload(id: string): Promise<void> {
  await Downloads.remove(id);
  await refreshDownloadTasks();
}

export async function removeMediaDownloads(mediaId: string): Promise<void> {
  await Downloads.removeMedia(mediaId);
  await refreshDownloadTasks();
}

export async function clearAllDownloads(): Promise<void> {
  await Downloads.clearAll();
  await refreshDownloadTasks();
}
