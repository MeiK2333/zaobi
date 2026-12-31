import { cleanup, computed, effect, List, Scroll, signal, Text, View } from "nsh";
import { CachedImage } from "../components/CachedImage";
import { Downloads, ImageCache, type ImageCacheStats } from "../core/bridge";
import {
  activeDownloadCount,
  clearAllDownloads,
  getOfflineCoverUrl,
  groupDownloadsByWork,
  pauseAllDownloads,
  pauseDownload,
  pauseMediaDownloads,
  removeDownload,
  removeMediaDownloads,
  resumeAllDownloads,
  resumeDownload,
  resumeMediaDownloads,
  retryAllFailedDownloads,
  totalDownloadedBytes,
} from "../core/downloads";
import { requestErrorMessage } from "../core/errors";
import { formatBytes, formatSpeed } from "../core/format";
import { t } from "../core/i18n";
import {
  downloadTasks,
  getCachedMediaItem,
  refreshDownloadTasks,
} from "../core/store";
import type {
  DownloadedWorkGroup,
  DownloadStatus,
  DownloadTask,
  MediaItem,
  MediaKindFilter,
} from "../core/types";
import {
  Badge,
  Button,
  Dialog,
  Empty,
  PageContainer,
  PageHeading,
  ProgressBar,
  Select,
  Separator,
  Surface,
  Tab,
  Tabs,
  Toggle,
  ToggleGroup,
} from "../ui";

export interface DownloadsPageProps {
  onBack: () => void;
  onSelectMedia: (item: MediaItem) => void;
}

type DownloadsTab = "downloaded" | "queue";
type DownloadSort = "recent" | "size";

function statusTone(status: DownloadStatus) {
  switch (status) {
    case "completed":
      return "success" as const;
    case "downloading":
      return "primary" as const;
    case "failed":
      return "destructive" as const;
    case "paused":
      return "warning" as const;
    default:
      return "neutral" as const;
  }
}

function workProgressTone(group: DownloadedWorkGroup) {
  if (group.activeCount > 0) return "primary" as const;
  if (group.pausedCount > 0) return "warning" as const;
  if (group.failedCount > 0) return "destructive" as const;
  return "success" as const;
}

function itemLabel(task: DownloadTask): string {
  const idx = task.title.lastIndexOf(" · ");
  return idx >= 0 ? task.title.slice(idx + 3) : task.title;
}

function taskProgressRatio(task: DownloadTask): number {
  if (task.status === "completed") return 1;
  if (task.total <= 0) return 0;
  return Math.max(0, Math.min(1, task.progress / task.total));
}

function workProgressRatio(group: DownloadedWorkGroup): number {
  if (group.totalCount <= 0) return 0;
  const partial = group.currentTask ? taskProgressRatio(group.currentTask) : 0;
  return Math.max(0, Math.min(1, (group.completedCount + partial) / group.totalCount));
}

function taskProgressText(task: DownloadTask): string {
  const base =
    task.total > 0
      ? `${Math.round(taskProgressRatio(task) * 100)}% · ${task.progress} / ${task.total}`
      : task.status === "downloading"
        ? t("settings.downloads.resolving")
        : task.status === "queued"
          ? t("settings.downloads.waiting")
          : t(`settings.downloads.status.${task.status}`);
  return task.errorMsg ? `${base} · ${requestErrorMessage(task.errorMsg)}` : base;
}

function sameStringList(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

interface DownloadedWorkCardProps {
  mediaId: string;
  getGroup: () => DownloadedWorkGroup | undefined;
  expanded: () => boolean;
  onToggleExpand: () => void;
  onOpenWork: (group: DownloadedWorkGroup) => void;
  onRemoveWork: (group: DownloadedWorkGroup) => void;
  onRemoveTask: (task: DownloadTask) => void;
}

/** Mounted once per mediaId so progress ticks update text/bar in place without remounting buttons. */
function DownloadedWorkCard(props: DownloadedWorkCardProps) {
  const group = computed(() => props.getGroup());
  const hasCover = computed(() => Boolean(group()?.coverUrl));
  const hasRemaining = computed(() => {
    const g = group();
    return Boolean(g && g.totalCount > g.completedCount);
  });
  const hasCurrentTask = computed(() => Boolean(group()?.currentTask));
  const ratio = computed(() => {
    const g = group();
    return g ? workProgressRatio(g) : 0;
  });

  return (
    <Surface variant="card" class="gap-3">
      <View class="flex-row flex-wrap items-start gap-3">
        {hasCover() ? (
          <CachedImage
            url={group()?.coverUrl ?? ""}
            referer={group()?.item?.coverReferer}
            class="w-16 h-22 rounded-md"
            objectFit="cover"
          />
        ) : null}
        <View class="flex-1 min-w-44 gap-1.5">
          <View class="flex-row flex-wrap items-center gap-2">
            <Text class="text-base font-semibold text-foreground line-clamp-1">
              {group()?.title ?? ""}
            </Text>
            <Badge
              label={t(`media.${group()?.kind ?? "manga"}`)}
              tone="neutral"
            />
          </View>
          <Text class="text-xs text-muted-foreground tabular-nums">
            {(() => {
              const g = group();
              if (!g) return "";
              return g.totalCount > g.completedCount
                ? t("settings.downloads.workProgressSummary", {
                    done: g.completedCount,
                    total: g.totalCount,
                    percent: Math.round(ratio() * 100),
                    size: formatBytes(g.totalBytes),
                  })
                : t("settings.downloads.workSummary", {
                    count: g.completedCount,
                    size: formatBytes(g.totalBytes),
                  });
            })()}
          </Text>
          {hasRemaining() ? (
            <View class="gap-1 pt-0.5">
              <ProgressBar
                testID={`downloads-work-progress-${props.mediaId}`}
                value={ratio()}
                tone={group() ? workProgressTone(group()!) : "primary"}
                accessibilityLabel={`${group()?.title ?? ""} ${t("settings.downloads.progressLabel")}`}
              />
              {hasCurrentTask() ? (
                <Text class="text-xs text-muted-foreground line-clamp-1 tabular-nums">
                  {(() => {
                    const task = group()?.currentTask;
                    return task ? `${itemLabel(task)} · ${taskProgressText(task)}` : "";
                  })()}
                </Text>
              ) : null}
            </View>
          ) : null}
          <View class="flex-row flex-wrap items-center gap-2 pt-1">
            <Button
              testID={`downloads-open-${props.mediaId}`}
              variant="outline"
              size="sm"
              onPress={() => {
                const g = group();
                if (g) props.onOpenWork(g);
              }}
            >
              {t("settings.downloads.openWork")}
            </Button>
            <Button
              testID={`downloads-expand-${props.mediaId}`}
              variant="ghost"
              size="sm"
              onPress={props.onToggleExpand}
            >
              {props.expanded()
                ? t("settings.downloads.collapseItems")
                : t("settings.downloads.expandItems")}
            </Button>
            <Button
              testID={`downloads-remove-work-${props.mediaId}`}
              variant="destructive"
              size="sm"
              onPress={() => {
                const g = group();
                if (g) props.onRemoveWork(g);
              }}
            >
              {t("settings.downloads.removeWork")}
            </Button>
          </View>
        </View>
      </View>

      {props.expanded() ? (
        <View class="gap-2 pt-1">
          <Separator />
          <List
            viewport="parent"
            class="w-full"
            each={group()?.tasks ?? []}
            estimatedItemSize={52}
            keyExtractor={(task) => task.id}
          >
            {(task, rowIdx) => (
              <View class="gap-1.5">
                {rowIdx() > 0 ? <Separator /> : null}
                <View class="py-1.5 flex-row items-center justify-between gap-2">
                  <View class="flex-1 min-w-0 gap-0.5">
                    <Text class="text-sm text-foreground line-clamp-1">
                      {itemLabel(task())}
                    </Text>
                    <Text class="text-xs text-muted-foreground tabular-nums">
                      {formatBytes(task().byteSize)}
                    </Text>
                  </View>
                  <Button
                    testID={`downloads-remove-task-${task().id}`}
                    variant="ghost"
                    size="sm"
                    onPress={() => props.onRemoveTask(task())}
                  >
                    {t("gallery.button.delete")}
                  </Button>
                </View>
              </View>
            )}
          </List>
        </View>
      ) : null}
    </Surface>
  );
}

interface QueueWorkCardProps {
  mediaId: string;
  getGroup: () => DownloadedWorkGroup | undefined;
  expanded: () => boolean;
  onToggleExpand: () => void;
  onRemoveWork: (group: DownloadedWorkGroup) => void;
  onRemoveTask: (task: DownloadTask) => void;
}

/** Mounted once per mediaId in the queue tab so buttons keep steady hover/focus while progress updates. */
function QueueWorkCard(props: QueueWorkCardProps) {
  const group = computed(() => props.getGroup());
  const hasCover = computed(() => Boolean(group()?.coverUrl));
  const hasActive = computed(() => (group()?.activeCount ?? 0) > 0);
  const hasPaused = computed(() => (group()?.pausedCount ?? 0) > 0);
  const hasFailed = computed(() => (group()?.failedCount ?? 0) > 0);
  const hasCurrentTask = computed(() => Boolean(group()?.currentTask));
  const ratio = computed(() => {
    const g = group();
    return g ? workProgressRatio(g) : 0;
  });

  return (
    <Surface variant="card" class="gap-3">
      <View class="flex-row flex-wrap items-start gap-3">
        {hasCover() ? (
          <CachedImage
            url={group()?.coverUrl ?? ""}
            referer={group()?.item?.coverReferer}
            class="w-16 h-22 rounded-md"
            objectFit="cover"
          />
        ) : null}
        <View class="flex-1 min-w-44 gap-1.5">
          <View class="flex-row flex-wrap items-center gap-2">
            <Text class="text-base font-semibold text-foreground line-clamp-1">
              {group()?.title ?? ""}
            </Text>
            <Badge
              label={t(`media.${group()?.kind ?? "manga"}`)}
              tone="neutral"
            />
          </View>
          <Text class="text-xs text-muted-foreground tabular-nums">
            {(() => {
              const g = group();
              if (!g) return "";
              return t("settings.downloads.queueWorkSummary", {
                done: g.completedCount,
                total: g.totalCount,
                percent: Math.round(ratio() * 100),
                remaining: g.queueTasks.length,
              });
            })()}
          </Text>
          <ProgressBar
            testID={`downloads-queue-work-progress-${props.mediaId}`}
            value={ratio()}
            indeterminate={Boolean(
              group()?.completedCount === 0 &&
                group()?.currentTask?.status === "downloading" &&
                group()?.currentTask?.total === 0,
            )}
            tone={group() ? workProgressTone(group()!) : "primary"}
            accessibilityLabel={`${group()?.title ?? ""} ${t("settings.downloads.progressLabel")}`}
          />
          {hasCurrentTask() ? (
            <Text class="text-xs text-muted-foreground line-clamp-1 tabular-nums">
              {(() => {
                const task = group()?.currentTask;
                return task ? `${itemLabel(task)} · ${taskProgressText(task)}` : "";
              })()}
            </Text>
          ) : null}
          <View class="flex-row flex-wrap items-center gap-2 pt-1">
            {hasActive() ? (
              <Button
                testID={`downloads-pause-work-${props.mediaId}`}
                variant="outline"
                size="sm"
                onPress={() => void pauseMediaDownloads(props.mediaId)}
              >
                {t("settings.downloads.pause")}
              </Button>
            ) : null}
            {hasPaused() ? (
              <Button
                testID={`downloads-resume-work-${props.mediaId}`}
                variant="outline"
                size="sm"
                onPress={() => void resumeMediaDownloads(props.mediaId, false)}
              >
                {t("settings.downloads.resume")}
              </Button>
            ) : null}
            {hasFailed() ? (
              <Button
                testID={`downloads-retry-work-${props.mediaId}`}
                variant="outline"
                size="sm"
                leadingIcon="refresh-cw"
                onPress={() => void resumeMediaDownloads(props.mediaId, true)}
              >
                {t("settings.downloads.retryFailed")}
              </Button>
            ) : null}
            <Button
              testID={`downloads-expand-queue-${props.mediaId}`}
              variant="ghost"
              size="sm"
              onPress={props.onToggleExpand}
            >
              {props.expanded()
                ? t("settings.downloads.collapseQueue")
                : t("settings.downloads.expandQueue", {
                    count: group()?.queueTasks.length ?? 0,
                  })}
            </Button>
            <Button
              testID={`downloads-remove-queue-work-${props.mediaId}`}
              variant="destructive"
              size="sm"
              onPress={() => {
                const g = group();
                if (g) props.onRemoveWork(g);
              }}
            >
              {t("settings.downloads.removeWork")}
            </Button>
          </View>
        </View>
      </View>

      {props.expanded() ? (
        <View class="gap-2 pt-1">
          <Separator />
          <List
            viewport="parent"
            class="w-full"
            each={group()?.queueTasks ?? []}
            estimatedItemSize={74}
            keyExtractor={(task) => task.id}
          >
            {(task, rowIdx) => {
              const status = computed(() => task().status);
              const isActive = computed(() => status() === "queued" || status() === "downloading");
              const isPaused = computed(() => status() === "paused");
              const isFailed = computed(() => status() === "failed");
              return (
                <View class="gap-1.5">
                  {rowIdx() > 0 ? <Separator /> : null}
                  <View class="py-2 gap-1.5">
                  <View class="flex-row flex-wrap items-center justify-between gap-2">
                    <View class="flex-1 min-w-44 gap-0.5">
                      <Text class="text-sm font-medium text-foreground line-clamp-1">
                        {itemLabel(task())}
                      </Text>
                      <Text
                        testID={`downloads-progress-text-${task().id}`}
                        class="text-xs text-muted-foreground tabular-nums"
                      >
                        {taskProgressText(task())}
                      </Text>
                    </View>
                    <View class="flex-row items-center gap-2">
                      <Badge
                        label={t(`settings.downloads.status.${status()}`)}
                        tone={statusTone(status())}
                      />
                      {isActive() ? (
                        <Button
                          testID={`downloads-pause-${task().id}`}
                          variant="outline"
                          size="sm"
                          onPress={() => void pauseDownload(task().id)}
                        >
                          {t("settings.downloads.pause")}
                        </Button>
                      ) : isPaused() ? (
                        <Button
                          testID={`downloads-resume-${task().id}`}
                          variant="outline"
                          size="sm"
                          onPress={() => void resumeDownload(task().id)}
                        >
                          {t("settings.downloads.resume")}
                        </Button>
                      ) : isFailed() ? (
                        <Button
                          testID={`downloads-retry-${task().id}`}
                          variant="outline"
                          size="sm"
                          onPress={() => void resumeDownload(task().id)}
                        >
                          {t("settings.downloads.retry")}
                        </Button>
                      ) : null}
                      <Button
                        testID={`downloads-remove-${task().id}`}
                        variant="destructive"
                        size="sm"
                        onPress={() => props.onRemoveTask(task())}
                      >
                        {t("gallery.button.delete")}
                      </Button>
                    </View>
                  </View>
                  <ProgressBar
                    testID={`downloads-progress-${task().id}`}
                    value={taskProgressRatio(task())}
                    indeterminate={status() === "downloading" && task().total === 0}
                    tone={statusTone(status())}
                    accessibilityLabel={`${task().title} ${t("settings.downloads.progressLabel")}`}
                  />
                  </View>
                </View>
              );
            }}
          </List>
        </View>
      ) : null}
    </Surface>
  );
}

export function DownloadsPage(props: DownloadsPageProps) {
  const activeTab = signal<DownloadsTab>(activeDownloadCount() > 0 ? "queue" : "downloaded");
  const kindFilter = signal<MediaKindFilter>("all");
  const sortMode = signal<DownloadSort>("recent");
  const expandedDownloadedIds = signal<Set<string>>(new Set());
  const expandedQueueIds = signal<Set<string>>(new Set());
  const mediaById = signal<Map<string, MediaItem>>(new Map());
  const coversById = signal<Map<string, string>>(new Map());
  const cacheStats = signal<ImageCacheStats | null>(null);
  const downloadSpeed = signal(0);

  const pendingRemoveTask = signal<DownloadTask | null>(null);
  const pendingRemoveWork = signal<DownloadedWorkGroup | null>(null);
  const clearAllOpen = signal(false);
  const busyDelete = signal(false);

  const allTasks = computed(() => downloadTasks());
  const hasAnyTasks = computed(() => allTasks().length > 0);
  const allGroups = computed(() => groupDownloadsByWork(allTasks(), mediaById(), coversById()));
  const groupByMediaId = computed(() => {
    const map = new Map<string, DownloadedWorkGroup>();
    for (const g of allGroups()) map.set(g.mediaId, g);
    return map;
  });

  const queueGroups = computed(() =>
    allGroups()
      .filter((group) => group.queueTasks.length > 0)
      .sort((a, b) => {
        const aRunning = a.activeCount > 0 ? 0 : a.pausedCount > 0 ? 1 : 2;
        const bRunning = b.activeCount > 0 ? 0 : b.pausedCount > 0 ? 1 : 2;
        return aRunning - bRunning || a.mediaId.localeCompare(b.mediaId);
      }),
  );

  const downloadedGroups = computed(() => {
    const groups = allGroups().filter((g) => g.completedCount > 0);
    const kind = kindFilter();
    const filtered = kind === "all" ? groups : groups.filter((g) => g.kind === kind);
    const sort = sortMode();
    return [...filtered].sort((a, b) =>
      sort === "size"
        ? b.totalBytes - a.totalBytes || a.mediaId.localeCompare(b.mediaId)
        : b.latestUpdatedAt - a.latestUpdatedAt,
    );
  });

  // Stabilize ordered ID lists so card components never remount while progress ticks.
  const downloadedWorkIds = signal<string[]>([]);
  const queueWorkIds = signal<string[]>([]);

  effect(() => {
    const next = downloadedGroups().map((g) => g.mediaId);
    if (!sameStringList(downloadedWorkIds(), next)) {
      downloadedWorkIds.set(next);
    }
  });

  effect(() => {
    const next = queueGroups().map((g) => g.mediaId);
    if (!sameStringList(queueWorkIds(), next)) {
      queueWorkIds.set(next);
    }
  });

  const hasDownloadedWorks = computed(() => downloadedWorkIds().length > 0);
  const hasQueueWorks = computed(() => queueWorkIds().length > 0);
  const totalQueueCount = computed(() =>
    queueGroups().reduce((sum, g) => sum + g.queueTasks.length, 0),
  );
  const hasActiveQueue = computed(() =>
    queueGroups().some((g) => g.activeCount > 0),
  );
  const currentDownloading = computed(() => {
    for (const group of queueGroups()) {
      if (group.currentTask?.status === "downloading") return group.currentTask;
    }
    return queueGroups()[0]?.currentTask;
  });
  const hasCurrentDownloading = computed(() => currentDownloading() !== undefined);
  const hasPausedQueue = computed(() =>
    queueGroups().some((g) => g.pausedCount > 0),
  );
  const hasFailedQueue = computed(() =>
    queueGroups().some((g) => g.failedCount > 0),
  );

  // Poll live progress & throughput speed while any task is queued or actively downloading.
  effect(() => {
    if (!hasActiveQueue()) {
      downloadSpeed.set(0);
      return;
    }
    const poll = () => {
      void refreshDownloadTasks().catch(() => undefined);
      void Downloads.speedBytesPerSec()
        .then((bps) => downloadSpeed.set(bps))
        .catch(() => undefined);
    };
    poll();
    const timer = setInterval(poll, 800);
    cleanup(() => clearInterval(timer));
  });

  // Load cached MediaItem metadata & persisted offline covers for any mediaId present in download tasks.
  effect(() => {
    const groups = allGroups();
    const ids = groups.map((g) => g.mediaId);
    const knownMedia = mediaById();
    const knownCovers = coversById();
    const missingMedia = ids.filter((id) => !knownMedia.has(id));
    const missingCovers = ids.filter((id) => !knownCovers.has(id));

    if (missingMedia.length > 0) {
      void Promise.all(
        missingMedia.map(async (id) => [id, await getCachedMediaItem(id)] as const),
      ).then((pairs) => {
        const found = pairs.filter((p): p is readonly [string, MediaItem] => Boolean(p[1]));
        if (found.length === 0) return;
        mediaById.update((prev) => {
          const next = new Map(prev);
          for (const [id, item] of found) next.set(id, item);
          return next;
        });
      });
    }

    if (missingCovers.length > 0) {
      void Promise.all(
        missingCovers.map(async (id) => [id, await getOfflineCoverUrl(id)] as const),
      ).then((pairs) => {
        const found = pairs.filter((p): p is readonly [string, string] => Boolean(p[1]));
        if (found.length === 0) return;
        coversById.update((prev) => {
          const next = new Map(prev);
          for (const [id, url] of found) next.set(id, url);
          return next;
        });
      });
    }
  });

  function toggleExpanded(target: typeof expandedDownloadedIds, mediaId: string) {
    target.update((prev) => {
      const next = new Set(prev);
      if (next.has(mediaId)) next.delete(mediaId);
      else next.add(mediaId);
      return next;
    });
  }

  function openWork(group: DownloadedWorkGroup) {
    if (group.item) {
      props.onSelectMedia(group.item);
      return;
    }
    const [sourceId = "", ...rest] = group.mediaId.split(":");
    props.onSelectMedia({
      id: group.mediaId,
      sourceId,
      externalId: rest.join(":"),
      kind: group.kind,
      title: group.title,
      coverUrl: group.coverUrl ?? "",
      authors: [],
      tags: [],
      updatedAt: group.latestUpdatedAt,
    });
  }

  async function confirmRemoveTask() {
    const target = pendingRemoveTask();
    if (!target || busyDelete()) return;
    busyDelete.set(true);
    try {
      await removeDownload(target.id);
      pendingRemoveTask.set(null);
    } finally {
      busyDelete.set(false);
    }
  }

  async function confirmRemoveWork() {
    const target = pendingRemoveWork();
    if (!target || busyDelete()) return;
    busyDelete.set(true);
    try {
      await removeMediaDownloads(target.mediaId);
      pendingRemoveWork.set(null);
    } finally {
      busyDelete.set(false);
    }
  }

  async function confirmClearAll() {
    if (busyDelete()) return;
    busyDelete.set(true);
    try {
      await clearAllDownloads();
      clearAllOpen.set(false);
    } finally {
      busyDelete.set(false);
    }
  }

  void refreshDownloadTasks().catch(() => undefined);
  void ImageCache.stats()
    .then((s) => cacheStats.set(s))
    .catch(() => undefined);

  const kinds: readonly MediaKindFilter[] = ["all", "manga", "illustration", "novel"];

  return (
    <View class="flex-1 w-full bg-background">
      <PageHeading
        title={t("settings.downloads.title")}
        onBack={props.onBack}
        backTestID="downloads-back"
        end={
          hasAnyTasks() ? (
            <Button
              testID="downloads-clear-all"
              variant="outline"
              size="sm"
              leadingIcon="trash"
              onPress={() => clearAllOpen.set(true)}
            >
              {t("settings.downloads.clearAll")}
            </Button>
          ) : undefined
        }
      />
      <Scroll class="flex-1 w-full">
        <PageContainer>

        <Surface variant="card" class="gap-3">
          <View class="flex-row flex-wrap items-center justify-between gap-4">
            <View class="gap-1">
              <Text class="text-xs text-muted-foreground">{t("settings.downloads.totalUsage")}</Text>
              <Text testID="downloads-total-bytes" class="text-lg font-semibold text-foreground tabular-nums">
                {formatBytes(totalDownloadedBytes())}
              </Text>
            </View>
            {hasActiveQueue() ? (
              <View class="gap-1">
                <Text class="text-xs text-muted-foreground">{t("settings.downloads.currentSpeed")}</Text>
                <Text testID="downloads-speed" class="text-lg font-semibold text-primary tabular-nums">
                  {formatSpeed(downloadSpeed())}
                </Text>
              </View>
            ) : null}
            <View class="gap-1">
              <Text class="text-xs text-muted-foreground">{t("settings.downloads.cacheUsage")}</Text>
              <Text class="text-sm font-medium text-muted-foreground tabular-nums">
                {cacheStats() ? formatBytes(cacheStats()!.totalBytes) : "—"}
              </Text>
            </View>
          </View>
          {hasCurrentDownloading() ? (
            <View class="gap-1.5 pt-1">
              <Separator />
              <View class="flex-row items-center justify-between gap-2 pt-1">
                <Text class="text-xs font-medium text-foreground line-clamp-1 flex-1">
                  {t("settings.downloads.activeBanner", {
                    title: currentDownloading()?.title ?? "",
                  })}
                </Text>
                <Text class="text-xs text-muted-foreground tabular-nums">
                  {currentDownloading() ? taskProgressText(currentDownloading()!) : ""}
                </Text>
              </View>
              <ProgressBar
                testID="downloads-active-progress"
                value={currentDownloading() ? taskProgressRatio(currentDownloading()!) : 0}
                indeterminate={Boolean(
                  currentDownloading()?.status === "downloading" &&
                    currentDownloading()?.total === 0,
                )}
                tone="primary"
                accessibilityLabel={t("settings.downloads.progressLabel")}
              />
            </View>
          ) : null}
        </Surface>

        <Tabs accessibilityLabel={t("settings.downloads.title")}>
          <Tab
            testID="downloads-tab-downloaded"
            selected={activeTab() === "downloaded"}
            label={`${t("settings.downloads.tabDownloaded")} (${downloadedWorkIds().length})`}
            onPress={() => activeTab.set("downloaded")}
          />
          <Tab
            testID="downloads-tab-queue"
            selected={activeTab() === "queue"}
            label={`${t("settings.downloads.tabQueue")} (${totalQueueCount()})`}
            onPress={() => activeTab.set("queue")}
          />
        </Tabs>

        {activeTab() === "downloaded" ? (
          <View class="gap-4">
            <View class="flex-row flex-wrap items-center justify-between gap-3">
              <ToggleGroup accessibilityLabel={t("media.filterLabel")} class="flex-wrap">
                {kinds.map((kind) => (
                  <Toggle
                    testID={`downloads-filter-${kind}`}
                    label={t(`media.${kind}`)}
                    pressed={kindFilter() === kind}
                    onChange={() => kindFilter.set(kind)}
                  />
                ))}
              </ToggleGroup>
              <Select
                accessibilityLabel={t("settings.downloads.sortLabel")}
                testID="downloads-sort"
                items={[
                  { value: "recent", label: t("settings.downloads.sortRecent") },
                  { value: "size", label: t("settings.downloads.sortSize") },
                ]}
                value={sortMode()}
                onChange={({ value }) =>
                  sortMode.set((value as DownloadSort) ?? "recent")
                }
              />
            </View>

            {!hasDownloadedWorks() ? (
              <Empty
                icon="download"
                title={t("settings.downloads.emptyDownloaded")}
                description={t("settings.downloads.emptyDownloadedDescription")}
              />
            ) : (
              <View class="gap-3">
                {downloadedWorkIds().map((mediaId) => (
                  <DownloadedWorkCard
                    mediaId={mediaId}
                    getGroup={() => groupByMediaId().get(mediaId)}
                    expanded={() => expandedDownloadedIds().has(mediaId)}
                    onToggleExpand={() => toggleExpanded(expandedDownloadedIds, mediaId)}
                    onOpenWork={openWork}
                    onRemoveWork={(group) => pendingRemoveWork.set(group)}
                    onRemoveTask={(task) => pendingRemoveTask.set(task)}
                  />
                ))}
              </View>
            )}
          </View>
        ) : (
          <View class="gap-3">
            {hasQueueWorks() ? (
              <View class="flex-row flex-wrap items-center gap-2">
                {hasActiveQueue() ? (
                  <Button
                    testID="downloads-pause-all"
                    variant="outline"
                    size="sm"
                    onPress={() => void pauseAllDownloads()}
                  >
                    {t("settings.downloads.pauseAll")}
                  </Button>
                ) : null}
                {hasPausedQueue() ? (
                  <Button
                    testID="downloads-resume-all"
                    variant="outline"
                    size="sm"
                    onPress={() => void resumeAllDownloads(false)}
                  >
                    {t("settings.downloads.resumeAll")}
                  </Button>
                ) : null}
                {hasFailedQueue() ? (
                  <Button
                    testID="downloads-retry-failed"
                    variant="outline"
                    size="sm"
                    leadingIcon="refresh-cw"
                    onPress={() => void retryAllFailedDownloads()}
                  >
                    {t("settings.downloads.retryFailed")}
                  </Button>
                ) : null}
              </View>
            ) : null}

            {!hasQueueWorks() ? (
              <Empty
                icon="download"
                title={t("settings.downloads.emptyQueue")}
              />
            ) : (
              <View class="gap-3">
                {queueWorkIds().map((mediaId) => (
                  <QueueWorkCard
                    mediaId={mediaId}
                    getGroup={() => groupByMediaId().get(mediaId)}
                    expanded={() => expandedQueueIds().has(mediaId)}
                    onToggleExpand={() => toggleExpanded(expandedQueueIds, mediaId)}
                    onRemoveWork={(group) => pendingRemoveWork.set(group)}
                    onRemoveTask={(task) => pendingRemoveTask.set(task)}
                  />
                ))}
              </View>
            )}
          </View>
        )}
        </PageContainer>
      </Scroll>

      <Dialog
        role="alertdialog"
        open={pendingRemoveTask() !== null}
        onOpenChange={({ open }) => {
          if (!open && !busyDelete()) pendingRemoveTask.set(null);
        }}
        title={t("settings.downloads.removeDialogTitle")}
        description={
          pendingRemoveTask()
            ? t("settings.downloads.removeDialogDescription", {
                title: pendingRemoveTask()!.title,
              })
            : undefined
        }
        footer={
          <>
            <Button
              testID="downloads-remove-task-cancel"
              variant="outline"
              disabled={busyDelete()}
              onPress={() => pendingRemoveTask.set(null)}
            >
              {t("common.cancel")}
            </Button>
            <Button
              testID="downloads-remove-task-confirm"
              variant="destructive"
              loading={busyDelete()}
              onPress={() => void confirmRemoveTask()}
            >
              {t("settings.downloads.removeConfirm")}
            </Button>
          </>
        }
      />

      <Dialog
        role="alertdialog"
        open={pendingRemoveWork() !== null}
        onOpenChange={({ open }) => {
          if (!open && !busyDelete()) pendingRemoveWork.set(null);
        }}
        title={t("settings.downloads.removeWorkDialogTitle")}
        description={
          pendingRemoveWork()
            ? t("settings.downloads.removeWorkDialogDescription", {
                title: pendingRemoveWork()!.title,
                size: formatBytes(pendingRemoveWork()!.totalBytes),
              })
            : undefined
        }
        footer={
          <>
            <Button
              testID="downloads-remove-work-cancel"
              variant="outline"
              disabled={busyDelete()}
              onPress={() => pendingRemoveWork.set(null)}
            >
              {t("common.cancel")}
            </Button>
            <Button
              testID="downloads-remove-work-confirm"
              variant="destructive"
              loading={busyDelete()}
              onPress={() => void confirmRemoveWork()}
            >
              {t("settings.downloads.removeWorkConfirm")}
            </Button>
          </>
        }
      />

      <Dialog
        role="alertdialog"
        open={clearAllOpen()}
        onOpenChange={({ open }) => {
          if (!busyDelete()) clearAllOpen.set(open);
        }}
        title={t("settings.downloads.clearAllDialogTitle")}
        description={t("settings.downloads.clearAllDialogDescription")}
        footer={
          <>
            <Button
              testID="downloads-clear-all-cancel"
              variant="outline"
              disabled={busyDelete()}
              onPress={() => clearAllOpen.set(false)}
            >
              {t("common.cancel")}
            </Button>
            <Button
              testID="downloads-clear-all-confirm"
              variant="destructive"
              loading={busyDelete()}
              onPress={() => void confirmClearAll()}
            >
              {t("settings.downloads.clearAllConfirm")}
            </Button>
          </>
        }
      />
    </View>
  );
}
