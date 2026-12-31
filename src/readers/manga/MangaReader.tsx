import { computed, effect, List, Scroll, signal, Text, View } from "nsh";
import { CachedImage } from "../../components/CachedImage";
import { ImageCache } from "../../core/bridge";
import { requestErrorMessage } from "../../core/errors";
import { t } from "../../core/i18n";
import { readerSettings, recordReadHistory, updateReaderSettings } from "../../core/store";
import type { Chapter, ImageAsset, MangaReadMode, MediaItem } from "../../core/types";
import { rewritePixivImageUrl } from "../../sources/pixivImage";
import { getSource } from "../../sources/registry";
import { Button, Empty, Separator, Spinner, Toggle, ToggleGroup } from "../../ui";

export interface MangaReaderProps {
  item: MediaItem;
  chapters: Chapter[];
  initialChapterIndex: number;
  initialPage?: number;
  /** Optional preloaded pages (useful for offline tests). */
  preloadedPages?: ImageAsset[];
  onClose: () => void;
}

export function MangaReader(props: MangaReaderProps) {
  const chapterIndex = signal(props.initialChapterIndex);
  const pages = signal<ImageAsset[]>(props.preloadedPages ?? []);
  const loading = signal(!props.preloadedPages);
  const error = signal<string | null>(null);
  const currentPage = signal(props.initialPage ?? 0);
  const zoomScale = signal(1);
  const liveZoom = signal(1);
  let loadRunId = 0;

  const currentChapter = computed(() => props.chapters[chapterIndex()]);
  const mode = computed<MangaReadMode>(() => readerSettings().mangaMode);
  const isZoomed = () => liveZoom() > 1.05;

  async function loadChapter(idx: number, startPage = 0) {
    const ch = props.chapters[idx];
    if (!ch) return;
    if (props.preloadedPages && idx === props.initialChapterIndex) {
      pages.set(props.preloadedPages);
      loading.set(false);
      return;
    }

    const source = getSource(props.item.sourceId);
    if (!source?.getMangaPages) {
      error.set(t("reader.unsupportedSource"));
      loading.set(false);
      return;
    }

    const run = ++loadRunId;
    loading.set(true);
    error.set(null);
    currentPage.set(startPage);
    zoomScale.set(1);
    liveZoom.set(1);

    try {
      const list = await source.getMangaPages(ch.externalId);
      if (run !== loadRunId) return;
      pages.set(list);
      if (list.length > 0) {
        void recordReadHistory({
          item: props.item,
          chapterId: ch.id,
          chapterTitle: ch.title,
          position: { kind: "manga", page: startPage, total: list.length },
        });
      }
    } catch (err) {
      if (run !== loadRunId) return;
      error.set(requestErrorMessage(err));
    } finally {
      if (run === loadRunId) loading.set(false);
    }
  }

  // Sliding-window prefetch around currentPage (N-1 .. N+3)
  effect(() => {
    const list = pages();
    const idx = currentPage();
    if (list.length === 0) return;
    const start = Math.max(0, idx - 1);
    const end = Math.min(list.length, idx + 4);
    const slice = list.slice(start, end).map((asset) => ({
      url: rewritePixivImageUrl(asset.url),
      referer: asset.referer ?? props.item.coverReferer,
    }));
    if (slice.length > 0) {
      void ImageCache.prefetch(slice).catch(() => undefined);
    }
  });

  function persistPage(pageIdx: number) {
    const ch = currentChapter();
    const total = pages().length;
    if (!ch || total === 0) return;
    void recordReadHistory({
      item: props.item,
      chapterId: ch.id,
      chapterTitle: ch.title,
      position: { kind: "manga", page: pageIdx, total },
    }).catch(() => undefined);
  }

  function stepSize(): number {
    if (mode() !== "double") return 1;
    const curr = pages()[currentPage()];
    if (curr?.width && curr?.height && curr.width > curr.height) return 1;
    return 2;
  }

  function goPrevPage() {
    if (isZoomed()) return;
    const next = Math.max(0, currentPage() - stepSize());
    if (next !== currentPage()) {
      currentPage.set(next);
      persistPage(next);
    } else if (chapterIndex() > 0) {
      const prevCh = chapterIndex() - 1;
      chapterIndex.set(prevCh);
      void loadChapter(prevCh, 0);
    }
  }

  function goNextPage() {
    if (isZoomed()) return;
    const total = pages().length;
    const next = Math.min(Math.max(0, total - 1), currentPage() + stepSize());
    if (next !== currentPage()) {
      currentPage.set(next);
      persistPage(next);
    } else if (chapterIndex() < props.chapters.length - 1) {
      const nextCh = chapterIndex() + 1;
      chapterIndex.set(nextCh);
      void loadChapter(nextCh, 0);
    }
  }

  function setZoom(next: number) {
    zoomScale.set(next);
    liveZoom.set(next);
  }

  void loadChapter(props.initialChapterIndex, props.initialPage ?? 0);

  const visibleSpread = computed<ImageAsset[]>(() => {
    const list = pages();
    const idx = currentPage();
    if (list.length === 0) return [];
    const first = list[idx];
    if (!first) return [];
    if (mode() !== "double") return [first];
    if (first.width && first.height && first.width > first.height) {
      return [first];
    }
    const second = list[idx + 1];
    if (!second || (second.width && second.height && second.width > second.height)) {
      return [first];
    }
    return [first, second];
  });

  return (
    <View class="flex-1 w-full bg-background">
      <View class="px-4 py-3 flex-row flex-wrap items-center justify-between gap-2 bg-card border-b border-border">
        <View class="flex-row items-center gap-2 flex-1">
          <Button testID="manga-reader-back" variant="outline" size="sm" onPress={props.onClose}>
            {t("common.back")}
          </Button>
          <View class="flex-1">
            <Text class="text-sm font-semibold text-foreground line-clamp-1">
              {props.item.title}
            </Text>
            <Text class="text-xs text-muted-foreground line-clamp-1">
              {currentChapter()?.title ?? ""}
            </Text>
          </View>
        </View>

        <ToggleGroup accessibilityLabel={t("reader.manga.modeLabel")}>
          <Toggle
            testID="manga-mode-webtoon"
            label={t("reader.manga.webtoon")}
            pressed={mode() === "webtoon"}
            onChange={() => void updateReaderSettings({ mangaMode: "webtoon" })}
          />
          <Toggle
            testID="manga-mode-ltr"
            label={t("reader.manga.singleLtr")}
            pressed={mode() === "single-ltr"}
            onChange={() => void updateReaderSettings({ mangaMode: "single-ltr" })}
          />
          <Toggle
            testID="manga-mode-rtl"
            label={t("reader.manga.singleRtl")}
            pressed={mode() === "single-rtl"}
            onChange={() => void updateReaderSettings({ mangaMode: "single-rtl" })}
          />
          <Toggle
            testID="manga-mode-double"
            label={t("reader.manga.double")}
            pressed={mode() === "double"}
            onChange={() => void updateReaderSettings({ mangaMode: "double" })}
          />
        </ToggleGroup>
      </View>

      <View class="flex-1 w-full">
        {loading() ? (
          <View class="flex-1 items-center justify-center gap-2">
            <Spinner />
            <Text class="text-sm text-muted-foreground">{t("ui.spinner.loading")}</Text>
          </View>
        ) : error() ? (
          <Empty
            icon="alert-circle"
            title={t("reader.loadFailed")}
            description={error()!}
            action={
              <Button variant="outline" onPress={() => void loadChapter(chapterIndex(), currentPage())}>
                {t("startup.action.retry")}
              </Button>
            }
          />
        ) : pages().length === 0 ? (
          <Empty icon="image" title={t("reader.noPages")} description={props.item.title} />
        ) : mode() === "webtoon" ? (
          <List
            testID="manga-webtoon-list"
            class="flex-1 w-full"
            each={pages()}
            estimatedItemSize={520}
            keyExtractor={(asset, i) => `${asset.url}-${i}`}
            onPrefetch={({ first, last }) => {
              const items = pages()
                .slice(first, last + 1)
                .map((a) => ({
                  url: rewritePixivImageUrl(a.url),
                  referer: a.referer ?? props.item.coverReferer,
                }));
              if (items.length > 0) void ImageCache.prefetch(items).catch(() => undefined);
            }}
          >
            {(asset) => (
              <CachedImage
                url={asset().url}
                referer={asset().referer ?? props.item.coverReferer}
                class="w-full h-[520px] bg-background"
                objectFit="contain"
              />
            )}
          </List>
        ) : (
          <Scroll
            testID="manga-paged-scroll"
            class="flex-1 w-full bg-background"
            minimumZoomScale={1}
            maximumZoomScale={4}
            zoomScale={zoomScale()}
            bouncesZoom
            centerContent
            onScroll={({ zoomScale: reported }) => liveZoom.set(reported)}
          >
            <View class="w-full flex-row items-center justify-center gap-2 p-4">
              {visibleSpread().map((asset) => (
                <CachedImage
                  url={asset.url}
                  referer={asset.referer ?? props.item.coverReferer}
                  class={visibleSpread().length === 2 ? "flex-1 h-[620px]" : "w-full max-w-2xl h-[620px]"}
                  objectFit="contain"
                />
              ))}
            </View>
          </Scroll>
        )}
      </View>

      <Separator />

      <View class="px-4 py-2.5 flex-row flex-wrap items-center justify-between gap-2 bg-card">
        <View class="flex-row items-center gap-2">
          <Button
            testID="manga-prev-page"
            variant="outline"
            size="sm"
            disabled={isZoomed() || (currentPage() === 0 && chapterIndex() === 0)}
            onPress={() => (mode() === "single-rtl" ? goNextPage() : goPrevPage())}
          >
            {mode() === "single-rtl" ? t("reader.nextPage") : t("reader.prevPage")}
          </Button>
          <Text testID="manga-page-counter" class="text-xs text-muted-foreground tabular-nums">
            {`${Math.min(currentPage() + 1, Math.max(1, pages().length))} / ${pages().length}`}
          </Text>
          <Button
            testID="manga-next-page"
            variant="outline"
            size="sm"
            disabled={
              isZoomed() ||
              (currentPage() >= Math.max(0, pages().length - 1) &&
                chapterIndex() >= props.chapters.length - 1)
            }
            onPress={() => (mode() === "single-rtl" ? goPrevPage() : goNextPage())}
          >
            {mode() === "single-rtl" ? t("reader.prevPage") : t("reader.nextPage")}
          </Button>
        </View>

        {mode() !== "webtoon" ? (
          <View class="flex-row items-center gap-1.5">
            <Button
              testID="manga-zoom-1x"
              variant={zoomScale() === 1 ? "primary" : "ghost"}
              size="sm"
              onPress={() => setZoom(1)}
            >
              1×
            </Button>
            <Button
              testID="manga-zoom-2x"
              variant={zoomScale() === 2 ? "primary" : "ghost"}
              size="sm"
              onPress={() => setZoom(2)}
            >
              2×
            </Button>
          </View>
        ) : null}
      </View>
    </View>
  );
}
