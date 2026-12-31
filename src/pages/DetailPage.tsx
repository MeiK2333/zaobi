import { computed, List, platform, Scroll, signal, Text, View, windowSize } from "nsh";
import { AdultContentNotice } from "../components/AdultContentNotice";
import { CachedImage } from "../components/CachedImage";
import { confirmAdultContent, isAdultContentConfirmed } from "../core/adultContent";
import { ImageCache } from "../core/bridge";
import {
  applyOfflineIllustrationOverrides,
  getOfflineCoverUrl,
  illustrationTaskId,
  loadDetailSnapshot,
  queueChaptersDownload,
  queueIllustrationDownload,
  saveDetailSnapshot,
  tasksByIdForMedia,
} from "../core/downloads";
import { requestErrorCode, requestErrorMessage } from "../core/errors";
import { t } from "../core/i18n";
import {
  findHistoryForMedia,
  isMediaInLibrary,
  toggleLibraryItem,
} from "../core/store";
import type { Chapter, DownloadStatus, ImageAsset, MediaItem, NamedRef } from "../core/types";
import { getSource } from "../sources/registry";
import { rewritePixivImageUrl } from "../sources/pixivImage";
import { ADULT_CONTENT_CONFIRMATION } from "../sources/types";
import {
  Badge,
  Button,
  CardButton,
  Checkbox,
  Empty,
  IconButton,
  ListItem,
  PageContainer,
  PageHeading,
  SectionHeading,
  Select,
  Separator,
  Spinner,
  Surface,
} from "../ui";

export interface DetailPageProps {
  item: MediaItem;
  onBack: () => void;
  onOpenMangaReader: (
    item: MediaItem, chapters: Chapter[], chapterIndex: number, initialPage?: number, initialFraction?: number,
  ) => void;
  onOpenIllustrationViewer: (item: MediaItem, images: ImageAsset[], initialIndex: number) => void;
  onOpenNovelReader?: (
    item: MediaItem,
    chapters: Chapter[],
    chapterIndex: number,
    initialBlockIndex?: number,
    initialCharOffset?: number,
    initialScrollY?: number,
  ) => void;
  onOpenAuthor: (sourceId: string, author: NamedRef) => void;
  onOpenTag: (sourceId: string, tag: NamedRef) => void;
}

function taskStatusTone(status: DownloadStatus) {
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

const CHAPTER_SEGMENT_SIZE = 100;

export function DetailPage(props: DetailPageProps) {
  const detailItem = signal<MediaItem>(props.item);
  const offlineCoverUrl = signal<string | null>(null);
  const chapters = signal<Chapter[]>([]);
  const images = signal<ImageAsset[]>([]);
  const loading = signal(true);
  const refreshing = signal(false);
  const usingSnapshot = signal(false);
  const error = signal<{ message: string; code?: string } | null>(null);
  const downloadNotice = signal<string | null>(null);

  // Batch multi-select & chapter list view state
  const selectMode = signal(false);
  const selectedIds = signal<Set<string>>(new Set());
  const lastSelectedIdx = signal<number | null>(null);
  const chaptersReversed = signal(false);
  const chapterSegment = signal<string>("all");

  const source = computed(() => getSource(detailItem().sourceId));
  const adultConfirmationRequired = computed(() => error()?.code === ADULT_CONTENT_CONFIRMATION);
  const mediaTasks = computed(() => tasksByIdForMedia(detailItem().id));

  const segmentOptions = computed(() => {
    const total = chapters().length;
    if (total <= CHAPTER_SEGMENT_SIZE) return [];
    const options: Array<{ value: string; label: string }> = [
      { value: "all", label: t("detail.segmentAll") },
    ];
    for (let start = 0; start < total; start += CHAPTER_SEGMENT_SIZE) {
      const end = Math.min(total, start + CHAPTER_SEGMENT_SIZE);
      options.push({
        value: String(start / CHAPTER_SEGMENT_SIZE),
        label: `${start + 1}–${end}`,
      });
    }
    return options;
  });

  const visibleChapterEntries = computed(() => {
    const list = chapters();
    let entries = list.map((chapter, origIndex) => ({ chapter, origIndex }));
    const seg = chapterSegment();
    if (seg !== "all") {
      const segIdx = Number(seg);
      if (Number.isInteger(segIdx) && segIdx >= 0) {
        const start = segIdx * CHAPTER_SEGMENT_SIZE;
        entries = entries.slice(start, start + CHAPTER_SEGMENT_SIZE);
      }
    }
    if (chaptersReversed()) {
      entries = [...entries].reverse();
    }
    return entries;
  });

  let runId = 0;

  async function loadDetail() {
    const current = ++runId;
    error.set(null);

    // 1. Load offline cover & detail snapshot immediately for instant offline-capable render.
    let hasSnapshot = false;
    try {
      const [cover, snapshot] = await Promise.all([
        getOfflineCoverUrl(props.item.id),
        loadDetailSnapshot(props.item.id),
      ]);
      if (current !== runId) return;
      if (cover) offlineCoverUrl.set(cover);
      if (snapshot) {
        if (snapshot.item) detailItem.set(snapshot.item);
        if (snapshot.chapters && snapshot.chapters.length > 0) {
          chapters.set(snapshot.chapters);
          hasSnapshot = true;
        }
        if (snapshot.images && snapshot.images.length > 0) {
          const localized = await applyOfflineIllustrationOverrides(props.item.id, snapshot.images);
          if (current !== runId) return;
          images.set(localized);
          hasSnapshot = true;
        }
        if (hasSnapshot) {
          loading.set(false);
        }
      }
    } catch {
      // Ignore snapshot read failures and continue to network.
    }

    const activeSource = getSource(props.item.sourceId);
    if (!activeSource) {
      loading.set(false);
      return;
    }

    if (hasSnapshot) {
      refreshing.set(true);
    } else {
      loading.set(true);
    }

    // 2. Refresh in background from network; fall back silently to snapshot when offline.
    try {
      const result = await activeSource.getDetail(props.item.externalId, {
        adultContentConfirmed: isAdultContentConfirmed(detailItem().id),
      });
      if (current !== runId) return;
      const nextChapters = result.chapters ?? [];
      const rawImages = result.images ?? [];
      const nextImages =
        rawImages.length > 0
          ? await applyOfflineIllustrationOverrides(result.item.id, rawImages)
          : [];
      if (current !== runId) return;

      detailItem.set(result.item);
      chapters.set(nextChapters);
      images.set(nextImages);
      usingSnapshot.set(false);
      error.set(null);

      // Persist latest detail snapshot for future offline visits.
      void saveDetailSnapshot(
        result.item,
        nextChapters.length > 0 ? nextChapters : undefined,
        rawImages.length > 0 ? rawImages : undefined,
      ).catch(() => undefined);
    } catch (err) {
      if (current !== runId) return;
      const code = requestErrorCode(err);
      if (hasSnapshot && code !== ADULT_CONTENT_CONFIRMATION) {
        usingSnapshot.set(true);
      } else {
        error.set({
          message: requestErrorMessage(err),
          code,
        });
      }
    } finally {
      if (current === runId) {
        loading.set(false);
        refreshing.set(false);
      }
    }
  }

  function handleConfirmAdultContent() {
    confirmAdultContent(detailItem().id);
    void loadDetail();
  }

  function exitSelectMode() {
    selectMode.set(false);
    selectedIds.set(new Set());
    lastSelectedIdx.set(null);
  }

  function toggleSelected(id: string, index: number) {
    selectedIds.update((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
    lastSelectedIdx.set(index);
  }

  function selectRangeTo(targetIdx: number) {
    const anchor = lastSelectedIdx();
    if (anchor === null) return;
    const start = Math.min(anchor, targetIdx);
    const end = Math.max(anchor, targetIdx);
    const list = chapters();
    selectedIds.update((prev) => {
      const next = new Set(prev);
      for (let i = start; i <= end; i++) {
        const ch = list[i];
        if (ch) next.add(ch.id);
      }
      return next;
    });
    lastSelectedIdx.set(targetIdx);
  }

  function selectAllChapters() {
    selectedIds.set(new Set(visibleChapterEntries().map((e) => e.chapter.id)));
  }

  function selectUndownloadedChapters() {
    const tasks = mediaTasks();
    selectedIds.set(
      new Set(
        visibleChapterEntries()
          .filter((e) => tasks.get(e.chapter.id)?.status !== "completed")
          .map((e) => e.chapter.id),
      ),
    );
  }

  function selectChaptersFromCurrent() {
    const list = chapters();
    const history = findHistoryForMedia(detailItem().id);
    let startIdx = 0;
    if (history?.chapterId) {
      const found = list.findIndex((ch) => ch.id === history.chapterId);
      if (found >= 0) startIdx = found;
    }
    const tasks = mediaTasks();
    selectedIds.set(
      new Set(
        list
          .slice(startIdx)
          .filter((ch) => tasks.get(ch.id)?.status !== "completed")
          .map((ch) => ch.id),
      ),
    );
  }

  function selectAllImages() {
    const id = detailItem().id;
    selectedIds.set(new Set(images().map((_, idx) => illustrationTaskId(id, idx))));
  }

  function selectUndownloadedImages() {
    const id = detailItem().id;
    const tasks = mediaTasks();
    selectedIds.set(
      new Set(
        images()
          .map((_, idx) => illustrationTaskId(id, idx))
          .filter((taskId) => tasks.get(taskId)?.status !== "completed"),
      ),
    );
  }

  async function handleDownloadChapter(chapter: Chapter) {
    downloadNotice.set(null);
    try {
      await queueChaptersDownload(detailItem(), [chapter], chapters());
      downloadNotice.set(t("detail.downloadQueued", { title: chapter.title }));
    } catch (err) {
      error.set({
        message: requestErrorMessage(err),
        code: requestErrorCode(err),
      });
    }
  }

  async function handleDownloadAll() {
    downloadNotice.set(null);
    const item = detailItem();
    const tasks = mediaTasks();
    try {
      if (item.kind === "illustration") {
        const imgs = images();
        const indices = imgs
          .map((_, idx) => idx)
          .filter((idx) => tasks.get(illustrationTaskId(item.id, idx))?.status !== "completed");
        if (indices.length === 0) return;
        const count = await queueIllustrationDownload(item, imgs, indices);
        downloadNotice.set(t("detail.downloadBatchQueued", { count }));
      } else {
        const list = chapters();
        const targets = list.filter((ch) => tasks.get(ch.id)?.status !== "completed");
        if (targets.length === 0) return;
        const count = await queueChaptersDownload(item, targets, list);
        downloadNotice.set(t("detail.downloadBatchQueued", { count }));
      }
    } catch (err) {
      error.set({
        message: requestErrorMessage(err),
        code: requestErrorCode(err),
      });
    }
  }

  async function handleDownloadSelected() {
    const picked = selectedIds();
    if (picked.size === 0) return;
    downloadNotice.set(null);
    const item = detailItem();
    try {
      if (item.kind === "illustration") {
        const imgs = images();
        const indices = imgs
          .map((_, idx) => idx)
          .filter((idx) => picked.has(illustrationTaskId(item.id, idx)));
        if (indices.length === 0) return;
        const count = await queueIllustrationDownload(item, imgs, indices);
        downloadNotice.set(t("detail.downloadBatchQueued", { count }));
      } else {
        const list = chapters();
        const targets = list.filter((ch) => picked.has(ch.id));
        if (targets.length === 0) return;
        const count = await queueChaptersDownload(item, targets, list);
        downloadNotice.set(t("detail.downloadBatchQueued", { count }));
      }
      exitSelectMode();
    } catch (err) {
      error.set({
        message: requestErrorMessage(err),
        code: requestErrorCode(err),
      });
    }
  }

  async function handleDownloadSingleIllustration(idx: number) {
    downloadNotice.set(null);
    try {
      await queueIllustrationDownload(detailItem(), images(), [idx]);
      downloadNotice.set(t("detail.downloadQueued", { title: `${detailItem().title} #${idx + 1}` }));
    } catch (err) {
      error.set({
        message: requestErrorMessage(err),
        code: requestErrorCode(err),
      });
    }
  }

  function startReading() {
    const item = detailItem();
    const history = findHistoryForMedia(item.id);
    if (item.kind === "illustration") {
      const idx = history?.position.kind === "illustration" ? history.position.index : 0;
      props.onOpenIllustrationViewer(item, images(), idx);
      return;
    }
    const list = chapters();
    if (list.length === 0) return;
    // A Pixiv search result identifies a single work, even when it belongs to a series.
    let chIdx = item.sourceId === "pixiv-novel"
      ? Math.max(0, list.findIndex((chapter) => chapter.externalId === item.externalId))
      : 0;
    if (history?.chapterId) {
      const found = list.findIndex((c) => c.id === history.chapterId);
      if (found >= 0) chIdx = found;
    }
    if (item.kind === "novel" && props.onOpenNovelReader) {
      const resume =
        history?.position.kind === "novel" && (!history.chapterId || history.chapterId === list[chIdx].id)
          ? history.position
          : undefined;
      props.onOpenNovelReader(
        item,
        list,
        chIdx,
        resume?.blockIndex ?? 0,
        resume?.charOffset ?? 0,
        resume?.scrollY ?? 0,
      );
      return;
    }
    const resume = history?.position.kind === "manga" && (!history.chapterId || history.chapterId === list[chIdx].id)
      ? history.position : undefined;
    const fraction = resume?.fraction ?? 0;
    props.onOpenMangaReader(item, list, chIdx, resume?.page ?? 0,
      Number.isFinite(fraction) ? Math.max(0, Math.min(fraction, 1)) : 0);
  }

  const saved = () => isMediaInLibrary(detailItem().id);
  const hasHistory = () => Boolean(findHistoryForMedia(detailItem().id));
  const hasDownloadableItems = () =>
    detailItem().kind === "illustration" ? images().length > 0 : chapters().length > 0;
  const canBatchSelect = () =>
    detailItem().kind === "illustration" ? images().length > 1 : chapters().length > 0;

  const imageColumns = () => {
    const winW = windowSize().width;
    const contentW = Math.min(winW, 896) - 40;
    if (contentW < 420) return 2;
    if (contentW < 640) return 3;
    return 4;
  };

  const imageRows = () => {
    const cols = imageColumns();
    const list = images();
    const rows: Array<Array<{ img: ImageAsset; idx: number } | null>> = [];
    for (let i = 0; i < list.length; i += cols) {
      const row: Array<{ img: ImageAsset; idx: number } | null> = list
        .slice(i, i + cols)
        .map((img, offset) => ({ img, idx: i + offset }));
      while (row.length < cols) row.push(null);
      rows.push(row);
    }
    return rows;
  };

  void loadDetail();

  return (
    <View class="flex-1 w-full bg-background">
      <PageHeading
        title={detailItem().title}
        onBack={props.onBack}
        backTestID="detail-back"
        end={
          <View class="flex-row items-center gap-2">
            {refreshing() ? <Spinner /> : null}
            <Badge label={t(`media.${detailItem().kind}`)} tone="primary" />
          </View>
        }
      />
      <Scroll class="flex-1 w-full">
        <PageContainer>

        <Surface variant="card" class="flex-row flex-wrap gap-4">
          <CachedImage
            url={offlineCoverUrl() ?? detailItem().coverUrl}
            referer={detailItem().coverReferer}
            class="w-32 h-44 rounded-md"
            objectFit="cover"
          />
          <View class="flex-1 min-w-52 gap-2.5">
            <Text class="text-xl font-semibold text-foreground">{detailItem().title}</Text>

            {detailItem().authors.length > 0 ? (
              source()?.getAuthorWorks ? (
                <View class="flex-row flex-wrap items-center gap-1.5">
                  {detailItem().authors.map((author) => (
                    <Button
                      variant="secondary"
                      size="sm"
                      onPress={() => props.onOpenAuthor(detailItem().sourceId, author)}
                    >
                      {author.name}
                    </Button>
                  ))}
                </View>
              ) : (
                <Text class="text-sm text-muted-foreground">
                  {detailItem().authors.map((author) => author.name).join(" / ")}
                </Text>
              )
            ) : null}

            {detailItem().tags.length > 0 ? (
              source()?.getTagWorks ? (
                <View class="flex-row flex-wrap items-center gap-1.5">
                  {detailItem().tags.slice(0, 8).map((tag) => (
                    <Button
                      variant="ghost"
                      size="sm"
                      onPress={() => props.onOpenTag(detailItem().sourceId, tag)}
                    >
                      {`#${tag.name}`}
                    </Button>
                  ))}
                </View>
              ) : (
                <Text class="text-sm text-muted-foreground">
                  {detailItem().tags
                    .slice(0, 8)
                    .map((tag) => `#${tag.name}`)
                    .join(" ")}
                </Text>
              )
            ) : null}

            <View class="flex-row flex-wrap items-center gap-2 pt-1">
              <Button
                testID="detail-start-reading"
                variant="primary"
                disabled={
                  loading() ||
                  (detailItem().kind === "illustration" ? images().length === 0 : chapters().length === 0)
                }
                onPress={startReading}
              >
                {hasHistory() ? t("detail.continueReading") : t("detail.startReading")}
              </Button>
              <Button
                testID="detail-toggle-library"
                variant={saved() ? "secondary" : "outline"}
                leadingIcon="bookmark"
                onPress={() => void toggleLibraryItem(detailItem())}
              >
                {saved() ? t("detail.inLibrary") : t("detail.addToLibrary")}
              </Button>
              {hasDownloadableItems() ? (
                <Button
                  testID={
                    detailItem().kind === "illustration"
                      ? "detail-download-illustration"
                      : "detail-download-all"
                  }
                  variant="outline"
                  leadingIcon="download"
                  onPress={() => void handleDownloadAll()}
                >
                  {t("detail.downloadAll")}
                </Button>
              ) : null}
              {canBatchSelect() ? (
                <Button
                  testID="detail-batch-toggle"
                  variant={selectMode() ? "secondary" : "ghost"}
                  onPress={() => {
                    if (selectMode()) exitSelectMode();
                    else selectMode.set(true);
                  }}
                >
                  {selectMode() ? t("detail.selectDone") : t("detail.batchDownload")}
                </Button>
              ) : null}
            </View>
          </View>
        </Surface>

        {detailItem().summary ? (
          <Surface variant="muted" class="gap-1">
            <Text class="text-sm text-foreground">{detailItem().summary}</Text>
          </Surface>
        ) : null}

        {usingSnapshot() ? (
          <Surface variant="muted" class="flex-row flex-wrap items-center justify-between gap-2 py-2.5 px-3">
            <Text class="text-xs text-muted-foreground flex-1">
              {t("detail.offlineSnapshotNotice")}
            </Text>
            <Button
              testID="detail-refresh-snapshot"
              variant="outline"
              size="sm"
              leadingIcon="refresh-cw"
              onPress={() => void loadDetail()}
            >
              {t("common.refresh")}
            </Button>
          </Surface>
        ) : null}

        {downloadNotice() ? (
          <Surface variant="muted" class="py-2.5 px-3">
            <Text class="text-xs text-foreground">{downloadNotice()}</Text>
          </Surface>
        ) : null}

        {selectMode() && canBatchSelect() ? (
          <Surface variant="muted" class="gap-2.5 py-3 px-3.5">
            <Text class="text-xs text-muted-foreground">{t("detail.selectRangeHint")}</Text>
            <View class="flex-row flex-wrap items-center justify-between gap-2">
              <View class="flex-row flex-wrap items-center gap-2">
                <Button
                  testID="detail-select-all"
                  variant="outline"
                  size="sm"
                  onPress={() =>
                    detailItem().kind === "illustration" ? selectAllImages() : selectAllChapters()
                  }
                >
                  {t("detail.selectAll")}
                </Button>
                <Button
                  testID="detail-select-undownloaded"
                  variant="outline"
                  size="sm"
                  onPress={() =>
                    detailItem().kind === "illustration"
                      ? selectUndownloadedImages()
                      : selectUndownloadedChapters()
                  }
                >
                  {t("detail.selectUndownloaded")}
                </Button>
                {detailItem().kind !== "illustration" ? (
                  <Button
                    testID="detail-select-from-current"
                    variant="outline"
                    size="sm"
                    onPress={selectChaptersFromCurrent}
                  >
                    {t("detail.selectFromCurrent")}
                  </Button>
                ) : null}
              </View>
              <Button
                testID="detail-download-selected"
                variant="primary"
                size="sm"
                leadingIcon="download"
                disabled={selectedIds().size === 0}
                onPress={() => void handleDownloadSelected()}
              >
                {t("detail.downloadSelected", { count: selectedIds().size })}
              </Button>
            </View>
          </Surface>
        ) : null}

        {loading() ? (
          <View class="items-center justify-center py-8 gap-2">
            <Spinner />
            <Text class="text-sm text-muted-foreground">{t("ui.spinner.loading")}</Text>
          </View>
        ) : error() ? (
          adultConfirmationRequired() ? (
            <AdultContentNotice
              sourceName={source()?.name ?? detailItem().sourceId}
              onConfirm={handleConfirmAdultContent}
            />
          ) : (
            <Empty
              icon="alert-circle"
              title={t("reader.loadFailed")}
              description={error()!.message}
              action={
                <Button variant="outline" onPress={() => void loadDetail()}>
                  {t("startup.action.retry")}
                </Button>
              }
            />
          )
        ) : detailItem().kind === "illustration" ? (
          <View class="gap-3">
            <SectionHeading title={t("detail.imagesHeading", { count: images().length })} />
            <List
              viewport="parent"
              class="w-full"
              each={imageRows()}
              estimatedItemSize={224}
              keyExtractor={(row, rowIdx) =>
                row.map((entry) => (entry ? `${entry.idx}:${entry.img.thumbUrl ?? entry.img.url}` : "_")).join("|") ||
                `img-row-${rowIdx}`
              }
              onPrefetch={({ first, last }) => {
                const prefetchItems = imageRows()
                  .slice(first, last + 1)
                  .flat()
                  .filter((entry): entry is { img: ImageAsset; idx: number } => entry !== null)
                  .map(({ img }) => ({
                    url: rewritePixivImageUrl(img.thumbUrl ?? img.url),
                    referer: img.referer ?? detailItem().coverReferer,
                  }))
                  .filter((p) => !p.url.startsWith("file://"));
                if (prefetchItems.length > 0) {
                  void ImageCache.prefetch(prefetchItems).catch(() => undefined);
                }
              }}
            >
              {(row) => (
                <View class="w-full flex-row gap-3 pb-3">
                  {row().map((entry) => {
                    if (!entry) return <View class="flex-1 min-w-0" />;
                    const taskId = illustrationTaskId(detailItem().id, entry.idx);
                    const task = mediaTasks().get(taskId);
                    const checked = selectedIds().has(taskId);
                    return (
                      <View class="flex-1 min-w-0 gap-1.5">
                        <CardButton
                          testID={`detail-image-${entry.idx}`}
                          accessibilityLabel={`#${entry.idx + 1}`}
                          selected={selectMode() && checked}
                          class="w-full p-2 gap-2"
                          onPress={() => {
                            if (selectMode()) {
                              toggleSelected(taskId, entry.idx);
                            } else {
                              props.onOpenIllustrationViewer(detailItem(), images(), entry.idx);
                            }
                          }}
                        >
                          <View class="w-full gap-1.5">
                            <CachedImage
                              url={entry.img.thumbUrl ?? entry.img.url}
                              referer={entry.img.referer ?? detailItem().coverReferer}
                              class="w-full h-36 rounded-md"
                              objectFit="cover"
                            />
                            <View class="flex-row items-center justify-between gap-1.5">
                              <Text class="text-xs font-medium text-foreground tabular-nums">
                                {`#${entry.idx + 1}`}
                              </Text>
                              {task ? (
                                <Badge
                                  label={
                                    task.status === "completed"
                                      ? t("detail.downloaded")
                                      : t(`settings.downloads.status.${task.status}`)
                                  }
                                  tone={taskStatusTone(task.status)}
                                />
                              ) : null}
                            </View>
                          </View>
                        </CardButton>
                        {selectMode() ? (
                          <Checkbox
                            testID={`detail-image-select-${entry.idx}`}
                            checked={checked}
                            label={`#${entry.idx + 1}`}
                            onChange={() => toggleSelected(taskId, entry.idx)}
                          />
                        ) : !task ? (
                          <View class="flex-row justify-end">
                            <IconButton
                              testID={`detail-image-download-${entry.idx}`}
                              icon="download"
                              variant="ghost"
                              size="sm"
                              accessibilityLabel={t("detail.download")}
                              onPress={() => void handleDownloadSingleIllustration(entry.idx)}
                            />
                          </View>
                        ) : null}
                      </View>
                    );
                  })}
                </View>
              )}
            </List>
          </View>
        ) : chapters().length === 0 ? (
          <Empty
            icon="book-open"
            title={t("detail.noChapters")}
            description={detailItem().title}
            action={
              <Button variant="outline" onPress={() => void loadDetail()}>
                {t("startup.action.retry")}
              </Button>
            }
          />
        ) : (
          <View class="gap-2">
            <SectionHeading
              title={t("detail.chaptersHeading", { count: chapters().length })}
              end={
                chapters().length > 1 ? (
                  <View class="flex-row flex-wrap items-center gap-2">
                    {segmentOptions().length > 0 ? (
                      <Select
                        accessibilityLabel={t("detail.segmentLabel")}
                        testID="detail-chapter-segment"
                        items={segmentOptions()}
                        value={chapterSegment()}
                        onChange={({ value }) => chapterSegment.set(value ?? "all")}
                      />
                    ) : null}
                    <Button
                      testID="detail-chapter-order"
                      variant="outline"
                      size="sm"
                      onPress={() => chaptersReversed.update((v) => !v)}
                    >
                      {chaptersReversed() ? t("detail.orderDesc") : t("detail.orderAsc")}
                    </Button>
                  </View>
                ) : undefined
              }
            />
            <Surface variant="card" class="p-2">
              <List
                viewport="parent"
                class="w-full"
                each={visibleChapterEntries()}
                estimatedItemSize={platform.desktop ? 44 : 56}
                keyExtractor={(entry) => entry.chapter.id}
              >
                {(entry, rowIdx) => {
                  const task = computed(() => mediaTasks().get(entry().chapter.id));
                  const hasTask = computed(() => task() !== undefined);
                  const isCompleted = computed(() => task()?.status === "completed");
                  const checked = computed(() => selectedIds().has(entry().chapter.id));
                  const showRangeBtn = computed(
                    () =>
                      selectMode() &&
                      lastSelectedIdx() !== null &&
                      lastSelectedIdx() !== entry().origIndex,
                  );
                  return (
                    <View class="gap-1">
                      {rowIdx() > 0 ? <Separator /> : null}
                      <ListItem
                        testID={`detail-chapter-${entry().origIndex}`}
                        leadingIcon={selectMode() ? undefined : "book-open"}
                        title={entry().chapter.title}
                        subtitle={(() => {
                          const count = entry().chapter.pageCount;
                          return count ? t("detail.pageCount", { count }) : undefined;
                        })()}
                        trailing={
                          selectMode() ? (
                            isCompleted() ? (
                              <Badge label={t("detail.downloaded")} tone="success" />
                            ) : undefined
                          ) : hasTask() ? (
                            <Badge
                              label={(() => {
                                const cur = task();
                                if (!cur) return "";
                                if (cur.status === "completed") return t("detail.downloaded");
                                if (cur.total > 0 && cur.status === "downloading") {
                                  return `${cur.progress}/${cur.total}`;
                                }
                                return t(`settings.downloads.status.${cur.status}`);
                              })()}
                              tone={task() ? taskStatusTone(task()!.status) : "neutral"}
                            />
                          ) : undefined
                        }
                        endAction={
                          selectMode() ? (
                            <View class="flex-row items-center gap-2">
                              {showRangeBtn() ? (
                                <Button
                                  testID={`detail-chapter-range-${entry().origIndex}`}
                                  variant="ghost"
                                  size="sm"
                                  onPress={() => selectRangeTo(entry().origIndex)}
                                >
                                  {t("detail.selectRange")}
                                </Button>
                              ) : null}
                              <Checkbox
                                testID={`detail-chapter-select-${entry().origIndex}`}
                                checked={checked()}
                                accessibilityLabel={entry().chapter.title}
                                onChange={() =>
                                  toggleSelected(entry().chapter.id, entry().origIndex)
                                }
                              />
                            </View>
                          ) : !hasTask() ? (
                            <Button
                              testID={`detail-chapter-download-${entry().origIndex}`}
                              variant="ghost"
                              size="sm"
                              leadingIcon="download"
                              onPress={() => void handleDownloadChapter(entry().chapter)}
                            >
                              {t("detail.download")}
                            </Button>
                          ) : undefined
                        }
                        onPress={() => {
                          if (selectMode()) {
                            toggleSelected(entry().chapter.id, entry().origIndex);
                            return;
                          }
                          if (detailItem().kind === "novel" && props.onOpenNovelReader) {
                            props.onOpenNovelReader(detailItem(), chapters(), entry().origIndex);
                          } else {
                            props.onOpenMangaReader(detailItem(), chapters(), entry().origIndex, 0);
                          }
                        }}
                      />
                    </View>
                  );
                }}
              </List>
            </Surface>
          </View>
        )}
        </PageContainer>
      </Scroll>
    </View>
  );
}
