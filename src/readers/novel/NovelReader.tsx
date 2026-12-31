import {
  batch,
  cleanup,
  computed,
  effect,
  keymap,
  lifecycle,
  signal,
  Storage,
  Text,
  untracked,
  View,
  windowSize,
} from "nsh";
import { AdultContentNotice } from "../../components/AdultContentNotice";
import { CachedImage } from "../../components/CachedImage";
import { confirmAdultContent, isAdultContentConfirmed } from "../../core/adultContent";
import { loadOfflineNovelBlocks } from "../../core/downloads";
import { requestErrorCode, requestErrorMessage } from "../../core/errors";
import { t } from "../../core/i18n";
import { readerSettings, recordReadHistory, updateReaderSettings } from "../../core/store";
import { translateBatch } from "../../core/translation";
import type { Chapter, MediaItem, NovelBlock, ReaderSettings } from "../../core/types";
import { getSource } from "../../sources/registry";
import { ADULT_CONTENT_CONFIRMATION, NOVEL_CONTENT_EMPTY } from "../../sources/types";
import { Button, Dialog, Empty, Spinner, Surface, Toast } from "../../ui";
import { NovelPagedViewport } from "./NovelPagedViewport";
import { NovelReaderMenu } from "./NovelReaderMenu";
import { NovelScrollViewport, type ScrollChapterSegment } from "./NovelScrollViewport";
import { findPageForAnchor, paginateChapter, type NovelAnchor } from "./pagination";
import { novelThemeClasses } from "./theme";
import { chapterTranslation } from "./translation";

const TRANSLATE_KEY = "mod+shift+t";
const NOTICE_KEY = "zaobi.translation.microsoft.notice.v1";

export interface NovelReaderProps {
  item: MediaItem;
  chapters: Chapter[];
  initialChapterIndex: number;
  initialBlockIndex?: number;
  initialCharOffset?: number;
  initialScrollY?: number;
  /** Optional preloaded blocks (used in offline tests). */
  preloadedBlocks?: NovelBlock[];
  /** Optional chapter loader override (used in offline tests). */
  loadChapter?: (chapter: Chapter) => Promise<NovelBlock[]>;
  /** Optional batch driver for offline reader tests. */
  translate?: (texts: string[]) => Promise<string[]>;
  onClose: () => void;
}

export function NovelReader(props: NovelReaderProps) {
  const chapterIndex = signal(props.initialChapterIndex);
  const loadedChapterIndex = signal(props.preloadedBlocks ? props.initialChapterIndex : -1);
  const blocks = signal<NovelBlock[]>(props.preloadedBlocks ?? []);
  const loading = signal(!props.preloadedBlocks);
  const error = signal<{ message: string; code?: string } | null>(null);

  const menu = signal(false);
  const panelOpen = signal(false);
  const notice = signal("");
  const previewImageUrl = signal<string | null>(null);

  const viewport = signal({
    width: windowSize().width || 390,
    height: windowSize().height || 844,
  });

  const anchor = signal<NovelAnchor>({
    blockIndex: Math.max(0, props.initialBlockIndex ?? 0),
    charOffset: Math.max(0, props.initialCharOffset ?? 0),
  });
  const pageIndex = signal(0);
  let pendingStartAtEnd = false;
  let lastScrollY = Math.max(0, props.initialScrollY ?? 0);

  // Continuous scroll state
  const scrollSegments = signal<ScrollChapterSegment[]>([]);
  const scrollProgress = signal(0);
  const scrollInitialBlock = signal(Math.max(0, props.initialBlockIndex ?? 0));
  const scrollInitialY = signal(Math.max(0, props.initialScrollY ?? 0));
  const scrollSeek = signal<{ id: number; progress: number } | null>(null);
  const scrollStep = signal<{ id: number; delta: -1 | 1 } | null>(null);
  const anchorToken = signal(0);
  const nextChapterLoading = signal(false);
  const nextChapterError = signal<string | null>(null);
  let seekId = 0;
  let stepId = 0;

  // Adjacent chapter prefetch cache for smooth transitions
  const chapterCache = new Map<number, NovelBlock[]>();
  const chapterInFlight = new Map<number, Promise<NovelBlock[]>>();
  const prevChapterBlocks = signal<NovelBlock[] | undefined>(undefined);
  const nextChapterBlocks = signal<NovelBlock[] | undefined>(undefined);

  // Chapter translation state
  const phase = signal<"idle" | "checking" | "notice" | "running" | "failed" | "original" | "translated">("idle");
  const completed = signal(0);
  let task: ReturnType<typeof chapterTranslation> | undefined;
  let translationRun = 0;

  let loadRunId = 0;
  let nextLoadRunId = 0;
  let disposed = false;

  const settings = computed(() => readerSettings());
  const isPaged = () => settings().novelMode === "paged";
  const currentChapter = computed(() => props.chapters[chapterIndex()]);
  const sourceName = computed(() => getSource(props.item.sourceId)?.name ?? props.item.sourceId);
  const adultConfirmationRequired = computed(() => error()?.code === ADULT_CONTENT_CONFIRMATION);
  const errorText = computed(() =>
    error()?.code === NOVEL_CONTENT_EMPTY
      ? t("reader.novel.contentUnavailable")
      : (error()?.message ?? ""),
  );

  const canTranslate = computed(
    () => !loading() && !error() && blocks().some((b) => b.type === "text" && b.text.trim()),
  );
  const visibleTranslation = computed(() => (phase() === "translated" ? task?.translated : undefined));
  const actionLabel = computed(() => {
    switch (phase()) {
      case "running":
        return t("reader.novel.cancelTranslation");
      case "failed":
        return t("startup.action.retry");
      case "translated":
        return t("reader.novel.showOriginal");
      case "original":
        return t("reader.novel.showTranslation");
      default:
        return t("reader.novel.translate");
    }
  });

  const pagination = computed(() => {
    const s = settings();
    const vp = viewport();
    return paginateChapter({
      chapterTitle: currentChapter()?.title ?? props.item.title,
      blocks: blocks(),
      translated: visibleTranslation(),
      viewportWidth: vp.width,
      viewportHeight: vp.height,
      fontSize: s.novelFontSize,
      lineHeightRatio: s.novelLineHeight,
      paragraphGap: s.novelParagraphGap,
      horizontalPadding: s.novelHorizontalPadding,
      firstLineIndent: s.novelFirstLineIndent,
      singleColumn: s.novelSingleColumn,
    });
  });

  const prevChapterLastPage = computed(() => {
    const prevIdx = chapterIndex() - 1;
    const prevBlocks = prevChapterBlocks();
    if (prevIdx < 0 || !prevBlocks) return undefined;
    const s = settings();
    const vp = viewport();
    const res = paginateChapter({
      chapterTitle: props.chapters[prevIdx]?.title ?? "",
      blocks: prevBlocks,
      viewportWidth: vp.width,
      viewportHeight: vp.height,
      fontSize: s.novelFontSize,
      lineHeightRatio: s.novelLineHeight,
      paragraphGap: s.novelParagraphGap,
      horizontalPadding: s.novelHorizontalPadding,
      firstLineIndent: s.novelFirstLineIndent,
      singleColumn: s.novelSingleColumn,
    });
    return res.pages[res.pages.length - 1];
  });

  const nextChapterFirstPage = computed(() => {
    const nextIdx = chapterIndex() + 1;
    const nextBlocks = nextChapterBlocks();
    if (nextIdx >= props.chapters.length || !nextBlocks) return undefined;
    const s = settings();
    const vp = viewport();
    const res = paginateChapter({
      chapterTitle: props.chapters[nextIdx]?.title ?? "",
      blocks: nextBlocks,
      viewportWidth: vp.width,
      viewportHeight: vp.height,
      fontSize: s.novelFontSize,
      lineHeightRatio: s.novelLineHeight,
      paragraphGap: s.novelParagraphGap,
      horizontalPadding: s.novelHorizontalPadding,
      firstLineIndent: s.novelFirstLineIndent,
      singleColumn: s.novelSingleColumn,
    });
    return res.pages[0];
  });

  // Sync pageIndex from anchor whenever pagination recomputes (resize, font/theme/column change, translation toggle, chapter load).
  effect(() => {
    const pages = pagination().pages;
    if (!pages.length) return;
    untracked(() => {
      if (pendingStartAtEnd) {
        // Wait until the target chapter's blocks are actually loaded before consuming startAtEnd.
        if (loadedChapterIndex() !== chapterIndex()) return;
        pendingStartAtEnd = false;
        const lastIdx = pages.length - 1;
        pageIndex.set(lastIdx);
        anchor.set(pages[lastIdx].startAnchor);
      } else {
        const nextIdx = findPageForAnchor(pages, anchor());
        pageIndex.set(nextIdx);
      }
    });
  });

  // Toast auto-dismiss
  effect(() => {
    if (!notice()) return;
    const timer = setTimeout(() => notice.set(""), 2400);
    return () => clearTimeout(timer);
  });

  // Coalesced, serialized reading history persistence
  let pendingHistory: Parameters<typeof recordReadHistory>[0] | undefined;
  let writingHistory = false;
  async function flushHistory() {
    if (writingHistory) return;
    writingHistory = true;
    while (pendingHistory) {
      const entry = pendingHistory;
      pendingHistory = undefined;
      try {
        await recordReadHistory(entry);
      } catch {
        // Ignore background persistence failures.
      }
    }
    writingHistory = false;
  }

  function scheduleHistory(ch: Chapter, blockIndex: number, charOffset: number, scrollYValue: number, immediate: boolean) {
    pendingHistory = {
      item: props.item,
      chapterId: ch.id,
      chapterTitle: ch.title,
      position: {
        kind: "novel",
        scrollY: Math.round(scrollYValue),
        blockIndex,
        charOffset,
      },
    };
    if (immediate || lifecycle() !== "active") {
      void flushHistory();
    }
  }

  // Persist history on paged position changes or lifecycle transitions
  effect(() => {
    const ch = currentChapter();
    const a = anchor();
    const mode = settings().novelMode;
    if (!ch || loading() || error() || !blocks().length) return;
    if (mode === "paged") {
      scheduleHistory(ch, a.blockIndex, a.charOffset, 0, true);
      return;
    }
    scheduleHistory(ch, a.blockIndex, a.charOffset, lastScrollY, lifecycle() !== "active");
    if (lifecycle() !== "active") return;
    const timer = setTimeout(() => void flushHistory(), 300);
    return () => clearTimeout(timer);
  });

  cleanup(() => {
    disposed = true;
    loadRunId++;
    nextLoadRunId++;
    translationRun++;
    task = undefined;
    void flushHistory();
  });

  function notify(text: string) {
    if (!disposed && text) notice.set(text);
  }

  function hideMenu() {
    if (!panelOpen()) menu.set(false);
  }

  function toggleMenu() {
    if (!panelOpen()) {
      notice.set("");
      menu.update((v) => !v);
    }
  }

  function resetTranslation() {
    translationRun++;
    task = undefined;
    phase.set("idle");
    completed.set(0);
  }

  function showText(next: "original" | "translated") {
    batch(() => {
      phase.set(next);
      if (!isPaged()) {
        anchorToken.update((n) => n + 1);
      }
    });
  }

  async function runTranslation() {
    const run = ++translationRun;
    const job = (task ??= chapterTranslation(blocks()));
    phase.set("running");
    try {
      while (job.completed < job.total) {
        await job.next(props.translate ?? translateBatch);
        if (run !== translationRun) return;
        completed.set(job.completed);
      }
      showText("translated");
    } catch {
      if (run === translationRun) phase.set("failed");
    }
  }

  async function translationAction() {
    switch (phase()) {
      case "running":
        return resetTranslation();
      case "failed":
        return runTranslation();
      case "original":
        return showText("translated");
      case "translated":
        return showText("original");
      case "idle": {
        const run = ++translationRun;
        phase.set("checking");
        const accepted = await Storage.getItem(NOTICE_KEY).catch(() => null);
        if (run !== translationRun) return;
        if (accepted === "yes") return runTranslation();
        phase.set("notice");
      }
    }
  }

  async function fetchChapterBlocks(idx: number): Promise<NovelBlock[]> {
    const ch = props.chapters[idx];
    if (!ch) throw new Error(t("reader.unsupportedSource"));

    const cached = chapterCache.get(idx);
    if (cached) return cached;

    if (props.preloadedBlocks && idx === props.initialChapterIndex) {
      chapterCache.set(idx, props.preloadedBlocks);
      return props.preloadedBlocks;
    }

    const existing = chapterInFlight.get(idx);
    if (existing) return existing;

    const promise = (async () => {
      let content: NovelBlock[];
      if (props.loadChapter) {
        content = await props.loadChapter(ch);
      } else {
        const offline = await loadOfflineNovelBlocks(ch.id);
        if (offline) {
          content = offline;
        } else {
          const source = getSource(props.item.sourceId);
          if (!source?.getNovelContent) {
            throw new Error(t("reader.unsupportedSource"));
          }
          content = await source.getNovelContent(ch.externalId, {
            adultContentConfirmed: isAdultContentConfirmed(props.item.id),
          });
        }
      }
      chapterCache.set(idx, content);
      return content;
    })().finally(() => {
      chapterInFlight.delete(idx);
    });

    chapterInFlight.set(idx, promise);
    return promise;
  }

  function prefetchAdjacent(idx: number) {
    const nextIdx = idx + 1;
    const prevIdx = idx - 1;

    if (nextIdx < props.chapters.length) {
      const cachedNext = chapterCache.get(nextIdx);
      if (cachedNext) {
        nextChapterBlocks.set(cachedNext);
      } else {
        nextChapterBlocks.set(undefined);
        void fetchChapterBlocks(nextIdx)
          .then((content) => {
            if (!disposed && chapterIndex() === idx) nextChapterBlocks.set(content);
          })
          .catch(() => undefined);
      }
    } else {
      nextChapterBlocks.set(undefined);
    }

    if (prevIdx >= 0) {
      const cachedPrev = chapterCache.get(prevIdx);
      if (cachedPrev) {
        prevChapterBlocks.set(cachedPrev);
      } else {
        prevChapterBlocks.set(undefined);
        void fetchChapterBlocks(prevIdx)
          .then((content) => {
            if (!disposed && chapterIndex() === idx) prevChapterBlocks.set(content);
          })
          .catch(() => undefined);
      }
    } else {
      prevChapterBlocks.set(undefined);
    }
  }

  async function openChapter(
    idx: number,
    options?: {
      startAtEnd?: boolean;
      blockIndex?: number;
      charOffset?: number;
      scrollY?: number;
      announce?: boolean;
    },
  ) {
    const ch = props.chapters[idx];
    if (!ch) return;
    const run = ++loadRunId;
    nextLoadRunId++;
    resetTranslation();
    const startAtEnd = options?.startAtEnd === true;
    const targetBlock = Math.max(0, options?.blockIndex ?? 0);
    const targetChar = Math.max(0, options?.charOffset ?? 0);
    const targetScrollY = Math.max(0, options?.scrollY ?? 0);

    const cached =
      chapterCache.get(idx) ??
      (props.preloadedBlocks && idx === props.initialChapterIndex ? props.preloadedBlocks : undefined);

    if (cached) {
      batch(() => {
        chapterIndex.set(idx);
        loadedChapterIndex.set(idx);
        blocks.set(cached);
        scrollSegments.set([{ chapterIndex: idx, chapter: ch, blocks: cached }]);
        loading.set(false);
        error.set(null);
        nextChapterLoading.set(false);
        nextChapterError.set(null);
        pendingStartAtEnd = startAtEnd;
        anchor.set({ blockIndex: targetBlock, charOffset: targetChar });
        scrollInitialBlock.set(targetBlock);
        scrollInitialY.set(targetScrollY);
        lastScrollY = targetScrollY;
        scrollProgress.set(0);
      });
      if (options?.announce) notify(ch.title);
      prefetchAdjacent(idx);
      return;
    }

    batch(() => {
      chapterIndex.set(idx);
      loading.set(true);
      error.set(null);
      nextChapterLoading.set(false);
      nextChapterError.set(null);
      pendingStartAtEnd = startAtEnd;
      anchor.set({ blockIndex: targetBlock, charOffset: targetChar });
      scrollInitialBlock.set(targetBlock);
      scrollInitialY.set(targetScrollY);
      lastScrollY = targetScrollY;
      scrollProgress.set(0);
    });

    try {
      const content = await fetchChapterBlocks(idx);
      if (run !== loadRunId || disposed) return;
      batch(() => {
        loadedChapterIndex.set(idx);
        blocks.set(content);
        scrollSegments.set([{ chapterIndex: idx, chapter: ch, blocks: content }]);
        loading.set(false);
      });
      if (options?.announce) notify(ch.title);
      prefetchAdjacent(idx);
    } catch (err) {
      if (run !== loadRunId || disposed) return;
      batch(() => {
        error.set({
          message: requestErrorMessage(err),
          code: requestErrorCode(err),
        });
        loading.set(false);
      });
    }
  }

  async function appendNextChapterForScroll() {
    const segs = scrollSegments();
    if (!segs.length || nextChapterLoading()) return;
    const lastLoadedIdx = segs[segs.length - 1].chapterIndex;
    const nextIdx = lastLoadedIdx + 1;
    const nextCh = props.chapters[nextIdx];
    if (!nextCh) return;

    const run = ++nextLoadRunId;
    nextChapterLoading.set(true);
    nextChapterError.set(null);
    try {
      const content = await fetchChapterBlocks(nextIdx);
      if (run !== nextLoadRunId || disposed) return;
      // Avoid duplicates if already appended
      if (!scrollSegments().some((s) => s.chapterIndex === nextIdx)) {
        scrollSegments.update((prev) => [...prev, { chapterIndex: nextIdx, chapter: nextCh, blocks: content }]);
      }
      nextChapterLoading.set(false);
    } catch (err) {
      if (run !== nextLoadRunId || disposed) return;
      nextChapterError.set(requestErrorMessage(err));
      nextChapterLoading.set(false);
    }
  }

  function handleActiveScrollChapterChange(nextIdx: number) {
    const seg = scrollSegments().find((s) => s.chapterIndex === nextIdx);
    if (!seg || nextIdx === chapterIndex()) return;
    resetTranslation();
    batch(() => {
      chapterIndex.set(nextIdx);
      loadedChapterIndex.set(nextIdx);
      blocks.set(seg.blocks);
    });
    prefetchAdjacent(nextIdx);
  }

  function switchChapter(nextIdx: number) {
    if (nextIdx < 0 || nextIdx >= props.chapters.length) return;
    hideMenu();
    void openChapter(nextIdx);
  }

  function stepPage(delta: -1 | 1) {
    if (loading() || error() || panelOpen()) return;
    hideMenu();
    if (!isPaged()) {
      scrollStep.set({ id: ++stepId, delta });
      return;
    }
    const pages = pagination().pages;
    const target = pageIndex() + delta;
    if (target >= 0 && target < pages.length) {
      batch(() => {
        pageIndex.set(target);
        anchor.set(pages[target].startAnchor);
      });
      return;
    }
    if (delta > 0) {
      if (chapterIndex() + 1 < props.chapters.length) {
        void openChapter(chapterIndex() + 1);
      } else {
        notify(t("reader.novel.endOfBook"));
      }
    } else {
      if (chapterIndex() > 0) {
        void openChapter(chapterIndex() - 1, { startAtEnd: true });
      } else {
        notify(t("reader.novel.startOfBook"));
      }
    }
  }

  function handleSeek(value: number) {
    const clamped = Math.max(0, Math.min(1, value));
    if (isPaged()) {
      const pages = pagination().pages;
      if (!pages.length) return;
      const target = Math.round(clamped * (pages.length - 1));
      batch(() => {
        pageIndex.set(target);
        anchor.set(pages[target].startAnchor);
      });
    } else {
      scrollSeek.set({ id: ++seekId, progress: clamped });
    }
  }

  function handleUpdateSettings(patch: Partial<ReaderSettings>) {
    const switchingToScroll = patch.novelMode === "scroll" && isPaged();
    if (switchingToScroll) {
      const ch = currentChapter();
      if (ch) {
        batch(() => {
          scrollInitialBlock.set(anchor().blockIndex);
          scrollInitialY.set(0);
          scrollSegments.set([
            {
              chapterIndex: chapterIndex(),
              chapter: ch,
              blocks: blocks(),
            },
          ]);
        });
      }
    }
    void updateReaderSettings(patch);
  }

  function handleConfirmAdultContent() {
    confirmAdultContent(props.item.id);
    void openChapter(chapterIndex());
  }

  // Keyboard bindings (active when no modal sheet is open)
  effect(() => {
    if (panelOpen()) return;
    return keymap.bind({
      [TRANSLATE_KEY]: () => {
        if (canTranslate() && !previewImageUrl()) void translationAction();
      },
      m: toggleMenu,
      escape: () => {
        if (previewImageUrl()) {
          previewImageUrl.set(null);
        } else if (phase() === "notice") {
          resetTranslation();
        } else if (menu()) {
          hideMenu();
        } else {
          props.onClose();
        }
      },
      left: () => stepPage(-1),
      right: () => stepPage(1),
      pageup: () => stepPage(-1),
      pagedown: () => stepPage(1),
      space: () => {
        if (!menu()) stepPage(1);
      },
    });
  });

  // Load initial chapter
  void openChapter(props.initialChapterIndex, {
    blockIndex: props.initialBlockIndex,
    charOffset: props.initialCharOffset,
    scrollY: props.initialScrollY,
  });

  const colors = computed(() => novelThemeClasses(settings().novelTheme));
  const pagedProgress = computed(() => {
    const total = pagination().pages.length;
    if (total <= 1) return 1;
    return pageIndex() / (total - 1);
  });
  const menuProgress = computed(() => (isPaged() ? pagedProgress() : scrollProgress()));
  const menuProgressLabel = computed(() => {
    if (isPaged()) {
      const total = Math.max(1, pagination().pages.length);
      return `${Math.min(total, pageIndex() + 1)} / ${total}`;
    }
    return `${Math.round(scrollProgress() * 100)}%`;
  });
  const lastLoadedScrollChapter = computed(() => {
    const segs = scrollSegments();
    return segs.length ? segs[segs.length - 1].chapterIndex : chapterIndex();
  });

  return (
    <View class={`flex-1 w-full ${colors().surface}`}>
      {loading() ? (
        <View class="flex-1 items-center justify-center gap-2">
          <Spinner />
          <Text class={`text-sm ${colors().muted}`}>{t("ui.spinner.loading")}</Text>
          <Button variant="ghost" onPress={props.onClose}>
            {t("common.back")}
          </Button>
        </View>
      ) : error() ? (
        adultConfirmationRequired() ? (
          <View class="flex-1 items-center justify-center p-4 gap-3">
            <AdultContentNotice sourceName={sourceName()} onConfirm={handleConfirmAdultContent} />
            <Button variant="ghost" onPress={props.onClose}>
              {t("common.back")}
            </Button>
          </View>
        ) : (
          <Empty
            icon="alert-circle"
            title={t("reader.loadFailed")}
            description={errorText()}
            action={
              <View class="flex-row items-center gap-2">
                <Button variant="ghost" onPress={props.onClose}>
                  {t("common.back")}
                </Button>
                <Button variant="outline" onPress={() => void openChapter(chapterIndex())}>
                  {t("startup.action.retry")}
                </Button>
              </View>
            }
          />
        )
      ) : isPaged() ? (
        <NovelPagedViewport
          item={props.item}
          chapterTitle={currentChapter()?.title ?? props.item.title}
          pages={pagination().pages}
          pageIndex={pageIndex()}
          hasPrevChapter={chapterIndex() > 0}
          hasNextChapter={chapterIndex() < props.chapters.length - 1}
          prevChapterPage={prevChapterLastPage()}
          prevChapterTitle={props.chapters[chapterIndex() - 1]?.title}
          nextChapterPage={nextChapterFirstPage()}
          nextChapterTitle={props.chapters[chapterIndex() + 1]?.title}
          fontSize={settings().novelFontSize}
          lineHeight={pagination().lineHeight}
          paragraphGap={settings().novelParagraphGap}
          horizontalPadding={settings().novelHorizontalPadding}
          columnCount={pagination().columnCount}
          theme={settings().novelTheme}
          onViewportSize={(width, height) => {
            const cur = viewport();
            if (Math.abs(cur.width - width) >= 1 || Math.abs(cur.height - height) >= 1) {
              viewport.set({ width, height });
            }
          }}
          onStep={stepPage}
          onMenu={toggleMenu}
          onRead={hideMenu}
          onPreviewImage={(url) => previewImageUrl.set(url)}
        />
      ) : (
        <NovelScrollViewport
          item={props.item}
          segments={scrollSegments()}
          activeChapterIndex={chapterIndex()}
          activeChapterTitle={currentChapter()?.title ?? props.item.title}
          activeTranslation={visibleTranslation()}
          initialBlockIndex={scrollInitialBlock()}
          initialScrollY={scrollInitialY()}
          seek={scrollSeek()}
          pageStep={scrollStep()}
          anchorToken={anchorToken()}
          fontSize={settings().novelFontSize}
          lineHeight={Math.round(settings().novelFontSize * settings().novelLineHeight)}
          paragraphGap={settings().novelParagraphGap}
          horizontalPadding={settings().novelHorizontalPadding}
          firstLineIndent={settings().novelFirstLineIndent}
          theme={settings().novelTheme}
          hasNextChapter={lastLoadedScrollChapter() < props.chapters.length - 1}
          nextChapterLoading={nextChapterLoading()}
          nextChapterError={nextChapterError()}
          onRetryNextChapter={() => void appendNextChapterForScroll()}
          onRequestNextChapter={() => void appendNextChapterForScroll()}
          onActiveChapterChange={handleActiveScrollChapterChange}
          onPositionChange={({ blockIndex, scrollY: localY, progress }) => {
            lastScrollY = localY;
            scrollProgress.set(progress);
            const cur = anchor();
            if (cur.blockIndex !== blockIndex || cur.charOffset !== 0) {
              anchor.set({ blockIndex, charOffset: 0 });
            }
          }}
          onMenu={toggleMenu}
          onRead={hideMenu}
          onPreviewImage={(url) => previewImageUrl.set(url)}
        />
      )}

      {/* Non-blocking translation status banner when running or failed */}
      {phase() === "running" || phase() === "failed" ? (
        <View
          class={`absolute inset-x-3 ${menu() ? "top-20" : "top-3"}`}
        >
          <Surface variant="card" class="flex-row items-center gap-2 px-3 py-2">
            <Text class="flex-1 text-xs text-muted-foreground" accessibilityLiveRegion="polite">
              {t(phase() === "failed" ? "reader.novel.translationFailed" : "reader.novel.progress", {
                done: completed(),
                total: task?.total ?? 0,
              })}
            </Text>
            {phase() === "failed" ? (
              <View class="flex-row items-center gap-1">
                {!menu() ? (
                  <Button variant="outline" size="sm" onPress={() => void runTranslation()}>
                    {t("startup.action.retry")}
                  </Button>
                ) : null}
                <Button variant="ghost" size="sm" onPress={resetTranslation}>
                  {t("common.cancel")}
                </Button>
              </View>
            ) : !menu() ? (
              <Button variant="ghost" size="sm" onPress={resetTranslation}>
                {t("reader.novel.cancelTranslation")}
              </Button>
            ) : null}
          </Surface>
        </View>
      ) : null}

      {/* Immersive floating overlay menu */}
      {menu() ? (
        <NovelReaderMenu
          item={props.item}
          chapters={props.chapters}
          chapterIndex={chapterIndex()}
          settings={settings()}
          progress={menuProgress()}
          progressLabel={menuProgressLabel()}
          canSeek={isPaged() ? pagination().pages.length > 1 : !loading() && !error()}
          seekStep={isPaged() ? 1 / Math.max(1, pagination().pages.length - 1) : 0}
          canTranslate={canTranslate()}
          translationDisabled={phase() === "checking"}
          translationLabel={actionLabel()}
          translationTooltip={`${actionLabel()} (${keymap.label(TRANSLATE_KEY)})`}
          onTranslate={() => void translationAction()}
          onSeek={handleSeek}
          onChapter={switchChapter}
          onClose={props.onClose}
          onHide={hideMenu}
          onUpdateSettings={handleUpdateSettings}
          onPanelChange={(open) => panelOpen.set(open)}
        />
      ) : null}

      {/* Transient boundary notice positioned at bottom edge, never covering body text */}
      {notice() ? (
        <View class="absolute inset-x-0 bottom-10 items-center" style={{ pointerEvents: "none" }}>
          <Toast title={notice()} onDismissRequest={() => notice.set("")} />
        </View>
      ) : null}

      {/* First-time translation notice dialog */}
      <Dialog
        open={phase() === "notice"}
        title={t("reader.novel.notice")}
        description={t("reader.novel.privacy")}
        onOpenChange={({ open }) => {
          if (!open && phase() === "notice") resetTranslation();
        }}
        footer={
          <>
            <Button variant="outline" onPress={resetTranslation}>
              {t("common.cancel")}
            </Button>
            <Button
              variant="primary"
              onPress={() => {
                if (phase() !== "notice") return;
                void Storage.setItem(NOTICE_KEY, "yes").catch(() => undefined);
                void runTranslation();
              }}
            >
              {t("reader.novel.confirmTranslation")}
            </Button>
          </>
        }
      />

      {/* Inline illustration original preview dialog */}
      <Dialog
        open={previewImageUrl() !== null}
        onOpenChange={({ open }) => {
          if (!open) previewImageUrl.set(null);
        }}
        title={props.item.title}
        footer={
          <Button variant="outline" onPress={() => previewImageUrl.set(null)}>
            {t("common.done")}
          </Button>
        }
      >
        {previewImageUrl() ? (
          <CachedImage
            url={previewImageUrl()!}
            referer={props.item.coverReferer}
            class="w-full h-80 rounded-md"
            objectFit="contain"
          />
        ) : null}
      </Dialog>
    </View>
  );
}
