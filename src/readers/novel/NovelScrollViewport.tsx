import {
  cleanup,
  effect,
  Scroll,
  signal,
  Text,
  untracked,
  View,
  type Bounds,
  type ScrollRef,
  type ViewRef,
} from "nsh";
import { CachedImage } from "../../components/CachedImage";
import { t } from "../../core/i18n";
import type { Chapter, MediaItem, NovelBlock, NovelTheme } from "../../core/types";
import { Button, Separator, Spinner } from "../../ui";
import { NOVEL_FOOTER_HEIGHT, NOVEL_HEADER_HEIGHT } from "./pagination";
import { formatNovelParagraph, novelThemeClasses } from "./theme";

export interface ScrollChapterSegment {
  chapterIndex: number;
  chapter: Chapter;
  blocks: NovelBlock[];
}

export interface NovelScrollViewportProps {
  item: MediaItem;
  segments: ScrollChapterSegment[];
  activeChapterIndex: number;
  activeChapterTitle: string;
  activeTranslation?: (string | undefined)[];
  initialBlockIndex: number;
  initialScrollY: number;
  seek: { id: number; progress: number } | null;
  pageStep: { id: number; delta: -1 | 1 } | null;
  anchorToken: number;
  fontSize: number;
  lineHeight: number;
  paragraphGap: number;
  horizontalPadding: number;
  firstLineIndent: boolean;
  theme: NovelTheme;
  hasNextChapter: boolean;
  nextChapterLoading: boolean;
  nextChapterError: string | null;
  onRetryNextChapter: () => void;
  onRequestNextChapter: () => void;
  onActiveChapterChange: (chapterIndex: number) => void;
  onPositionChange: (pos: {
    chapterIndex: number;
    blockIndex: number;
    scrollY: number;
    progress: number;
  }) => void;
  onMenu: () => void;
  onRead: () => void;
  onPreviewImage: (url: string) => void;
}

/**
 * Seamless continuous vertical scroll viewport for novels.
 * Automatically appends the next chapter when approaching the end, tracks active chapter
 * and paragraph anchor across chapter boundaries, and preserves anchor on reflow.
 */
export function NovelScrollViewport(props: NovelScrollViewportProps) {
  let scroll: ScrollRef | undefined;
  let scrollY = 0;
  let viewportHeight = 0;
  let totalContentHeight = 0;
  let disposed = false;
  let restoredForFirstChapter = -1;
  let anchorRun = 0;

  const progressPct = signal(0);
  const segmentBounds = new Map<number, Bounds>();
  const blockFrames = new Map<string, Bounds>();
  const blockRefs = new Map<string, ViewRef>();

  cleanup(() => {
    disposed = true;
    anchorRun++;
  });

  function blockKey(chapterIndex: number, blockIndex: number) {
    return `${chapterIndex}:${blockIndex}`;
  }

  function findVisibleBlock(chIdx: number, localY: number): number {
    const seg = props.segments.find((s) => s.chapterIndex === chIdx);
    if (!seg) return 0;
    for (let i = 0; i < seg.blocks.length; i++) {
      const b = blockFrames.get(blockKey(chIdx, i));
      if (b && b.origin.y + b.size.height > localY) return i;
    }
    return Math.max(0, seg.blocks.length - 1);
  }

  function computeActiveSegment(y: number): ScrollChapterSegment | undefined {
    const segs = props.segments;
    if (segs.length === 0) return undefined;
    let active = segs[0];
    const probe = y + 40;
    for (const seg of segs) {
      const bounds = segmentBounds.get(seg.chapterIndex);
      if (bounds && bounds.origin.y <= probe) {
        active = seg;
      }
    }
    return active;
  }

  function reportPosition(y: number) {
    scrollY = Math.max(0, y);
    const active = computeActiveSegment(scrollY);
    if (!active) return;

    if (active.chapterIndex !== props.activeChapterIndex) {
      props.onActiveChapterChange(active.chapterIndex);
    }

    const segBound = segmentBounds.get(active.chapterIndex);
    const segTop = segBound?.origin.y ?? 0;
    const segHeight = segBound?.size.height ?? Math.max(1, totalContentHeight);
    const localY = Math.max(0, scrollY - segTop);
    const maxLocal = Math.max(1, segHeight - Math.max(1, viewportHeight));
    const progress = Math.max(0, Math.min(1, localY / maxLocal));
    progressPct.set(Math.round(progress * 100));

    const blockIndex = findVisibleBlock(active.chapterIndex, localY);
    props.onPositionChange({
      chapterIndex: active.chapterIndex,
      blockIndex,
      scrollY: Math.round(localY),
      progress,
    });

    // Trigger seamless next-chapter append when near the bottom of loaded content.
    if (
      props.hasNextChapter &&
      !props.nextChapterLoading &&
      !props.nextChapterError &&
      totalContentHeight > 0 &&
      viewportHeight > 0 &&
      scrollY + viewportHeight * 1.5 >= totalContentHeight
    ) {
      props.onRequestNextChapter();
    }
  }

  // Restore initial position once when the first segment's target block lays out.
  function tryRestoreInitial(chIdx: number, blockIndex: number, bounds: Bounds) {
    const first = props.segments[0];
    if (!first || first.chapterIndex !== chIdx || restoredForFirstChapter === chIdx) return;
    if (props.initialBlockIndex > 0 && blockIndex === props.initialBlockIndex) {
      restoredForFirstChapter = chIdx;
      const segTop = segmentBounds.get(chIdx)?.origin.y ?? 0;
      const targetY = Math.max(0, segTop + bounds.origin.y);
      scrollY = targetY;
      scroll?.scrollTo({ y: targetY, animated: false });
    } else if (props.initialBlockIndex === 0 && props.initialScrollY > 0 && blockIndex === 0) {
      restoredForFirstChapter = chIdx;
      scrollY = props.initialScrollY;
      scroll?.scrollTo({ y: props.initialScrollY, animated: false });
    }
  }

  // Handle progress slider seek within active chapter.
  let lastSeekId = props.seek?.id;
  effect(() => {
    const seek = props.seek;
    if (!seek || seek.id === lastSeekId) return;
    lastSeekId = seek.id;
    untracked(() => {
      const segBound = segmentBounds.get(props.activeChapterIndex);
      if (!segBound) return;
      const maxLocal = Math.max(0, segBound.size.height - Math.max(1, viewportHeight));
      const targetY = Math.max(0, segBound.origin.y + seek.progress * maxLocal);
      scroll?.scrollTo({ y: targetY, animated: false });
      reportPosition(targetY);
    });
  });

  // Handle keyboard PageUp/PageDown/Space scroll steps.
  let lastStepId = props.pageStep?.id;
  effect(() => {
    const step = props.pageStep;
    if (!step || step.id === lastStepId) return;
    lastStepId = step.id;
    untracked(() => {
      const jump = Math.max(120, Math.round((viewportHeight || 600) * 0.85));
      const nextY = Math.max(0, Math.min(Math.max(0, totalContentHeight - viewportHeight), scrollY + step.delta * jump));
      scroll?.scrollTo({ y: nextY, animated: true });
      reportPosition(nextY);
    });
  });

  // Re-anchor visible paragraph after translation toggle reflows text heights.
  let lastAnchorToken = props.anchorToken;
  effect(() => {
    const token = props.anchorToken;
    if (token === lastAnchorToken) return;
    lastAnchorToken = token;
    untracked(() => {
      const chIdx = props.activeChapterIndex;
      const segBound = segmentBounds.get(chIdx);
      const segTop = segBound?.origin.y ?? 0;
      const localY = Math.max(0, scrollY - segTop);
      if (localY <= 0) return;
      const idx = findVisibleBlock(chIdx, localY);
      const frame = blockFrames.get(blockKey(chIdx, idx));
      const ref = blockRefs.get(blockKey(chIdx, idx));
      if (!frame || !ref) return;
      const offset = localY - frame.origin.y;
      const run = ++anchorRun;
      void ref
        .measure()
        .then((measured) => {
          if (!measured || disposed || run !== anchorRun) return;
          const { origin, size } = measured.bounds;
          const delta = offset <= 0 ? offset : (offset * size.height) / Math.max(1, frame.size.height);
          const nextY = Math.max(0, segTop + origin.y + delta);
          scrollY = nextY;
          scroll?.scrollTo({ y: nextY, animated: false });
        })
        .catch(() => undefined);
    });
  });

  const colors = () => novelThemeClasses(props.theme);

  return (
    <View class={`flex-1 w-full ${colors().surface}`}>
      {/* Minimalist non-interactive header kept outside scroll area so it never overlaps text */}
      <View
        class={`w-full flex-row items-center justify-between ${colors().surface}`}
        style={{
          height: NOVEL_HEADER_HEIGHT,
          paddingLeft: props.horizontalPadding,
          paddingRight: props.horizontalPadding,
        }}
        accessibilityElementsHidden
      >
        <Text class={`text-xs line-clamp-1 ${colors().muted}`}>{props.activeChapterTitle}</Text>
      </View>

      <Scroll
        testID="novel-scroll"
        ref={(node) => {
          scroll = node;
        }}
        class="flex-1 w-full"
        onLayout={({ bounds }) => {
          viewportHeight = bounds.size.height;
        }}
        onPress={props.onMenu}
        onScrollDragStart={props.onRead}
        onScroll={({ offset }) => {
          reportPosition(offset.y);
        }}
        onScrollEnd={({ offset }) => {
          reportPosition(offset.y);
        }}
      >
        <View
          class="w-full max-w-3xl self-center"
          style={{
            paddingTop: 12,
            paddingBottom: 24,
            paddingLeft: props.horizontalPadding,
            paddingRight: props.horizontalPadding,
          }}
          onLayout={({ bounds }) => {
            totalContentHeight = bounds.size.height;
            // Short chapter may already fit within viewport; eagerly prefetch next chapter.
            if (
              props.hasNextChapter &&
              !props.nextChapterLoading &&
              !props.nextChapterError &&
              viewportHeight > 0 &&
              totalContentHeight <= viewportHeight * 1.5
            ) {
              props.onRequestNextChapter();
            }
          }}
        >
          <Each of={props.segments} key={(seg) => seg.chapter.id}>
            {(seg, segPos) => (
              <View
                onLayout={({ bounds }) => {
                  segmentBounds.set(seg().chapterIndex, bounds);
                }}
                style={{ gap: props.paragraphGap, marginTop: segPos() > 0 ? 32 : 0 }}
              >
                {segPos() > 0 ? <Separator /> : null}
                <Text
                  class={`font-semibold ${colors().text}`}
                  style={{
                    fontSize: Math.max(props.fontSize + 4, 22),
                    lineHeight: Math.round(Math.max(props.fontSize + 4, 22) * 1.35),
                  }}
                >
                  {seg().chapter.title}
                </Text>

                {seg().blocks.map((block, index) => {
                  const key = blockKey(seg().chapterIndex, index);
                  return block.type === "text" ? (
                    <Text
                      ref={(node) => {
                        if (node) blockRefs.set(key, node);
                        else blockRefs.delete(key);
                      }}
                      onLayout={({ bounds }) => {
                        blockFrames.set(key, bounds);
                        tryRestoreInitial(seg().chapterIndex, index, bounds);
                      }}
                      class={colors().text}
                      style={{
                        fontSize: props.fontSize,
                        lineHeight: props.lineHeight,
                      }}
                    >
                      {formatNovelParagraph(
                        (seg().chapterIndex === props.activeChapterIndex
                          ? props.activeTranslation?.[index]
                          : undefined) ?? block.text,
                        props.firstLineIndent,
                      )}
                    </Text>
                  ) : (
                    <View
                      class="items-center gap-2 py-2"
                      ref={(node) => {
                        if (node) blockRefs.set(key, node);
                        else blockRefs.delete(key);
                      }}
                      onLayout={({ bounds }) => {
                        blockFrames.set(key, bounds);
                        tryRestoreInitial(seg().chapterIndex, index, bounds);
                      }}
                    >
                      <CachedImage
                        url={block.url}
                        referer={block.referer ?? props.item.coverReferer}
                        class="w-full max-w-xl h-72 rounded-md"
                        objectFit="contain"
                      />
                      {block.caption ? (
                        <Text class={`text-xs text-center ${colors().muted}`}>{block.caption}</Text>
                      ) : null}
                      <Button
                        variant="ghost"
                        size="sm"
                        onPress={() => props.onPreviewImage(block.url)}
                      >
                        {t("reader.illustration.switchOriginal")}
                      </Button>
                    </View>
                  );
                })}
              </View>
            )}
          </Each>

          <View class="pt-6 pb-4 items-center gap-2">
            {props.nextChapterLoading ? (
              <View class="flex-row items-center gap-2 py-2">
                <Spinner size="sm" />
                <Text class={`text-xs ${colors().muted}`}>{t("reader.novel.loadingNextChapter")}</Text>
              </View>
            ) : props.nextChapterError ? (
              <View class="items-center gap-2 py-2">
                <Text class={`text-xs text-center ${colors().muted}`}>
                  {`${t("reader.novel.nextChapterFailed")}: ${props.nextChapterError}`}
                </Text>
                <Button variant="outline" size="sm" onPress={props.onRetryNextChapter}>
                  {t("startup.action.retry")}
                </Button>
              </View>
            ) : !props.hasNextChapter ? (
              <View class="w-full items-center gap-2 pt-2">
                <Separator />
                <Text class={`text-xs ${colors().muted}`}>{t("reader.novel.endOfBook")}</Text>
              </View>
            ) : null}
          </View>
        </View>
      </Scroll>

      {/* Minimalist non-interactive footer kept outside scroll area */}
      <View
        class={`w-full flex-row items-center justify-between ${colors().surface}`}
        style={{
          height: NOVEL_FOOTER_HEIGHT,
          paddingLeft: props.horizontalPadding,
          paddingRight: props.horizontalPadding,
        }}
        accessibilityElementsHidden
      >
        <Text class={`text-xs tabular-nums ${colors().muted}`}>{`${progressPct()}%`}</Text>
      </View>
    </View>
  );
}
