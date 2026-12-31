import {
  cleanup,
  createAnimatedValue,
  effect,
  linkedSignal,
  platform,
  reduceMotion,
  signal,
  Text,
  View,
  windowSize,
  type PanEvent,
  type PressEvent,
} from "nsh";
import { CachedImage } from "../../components/CachedImage";
import { t } from "../../core/i18n";
import type { MediaItem, NovelTheme } from "../../core/types";
import { Button, MOTION } from "../../ui";
import {
  NOVEL_COLUMN_GAP,
  NOVEL_FOOTER_HEIGHT,
  NOVEL_HEADER_HEIGHT,
  type NovelPage,
  type PageColumn,
  type PageFragment,
} from "./pagination";
import { novelThemeClasses } from "./theme";

export interface NovelPagedViewportProps {
  item: MediaItem;
  chapterTitle: string;
  pages: NovelPage[];
  pageIndex: number;
  hasPrevChapter: boolean;
  hasNextChapter: boolean;
  prevChapterPage?: NovelPage;
  prevChapterTitle?: string;
  nextChapterPage?: NovelPage;
  nextChapterTitle?: string;
  fontSize: number;
  lineHeight: number;
  paragraphGap: number;
  horizontalPadding: number;
  columnCount: 1 | 2;
  theme: NovelTheme;
  onViewportSize: (width: number, height: number) => void;
  onStep: (delta: -1 | 1) => void;
  onMenu: () => void;
  onRead: () => void;
  onPreviewImage: (url: string) => void;
}

function PageContent(props: {
  page: NovelPage;
  chapterTitle: string;
  pageLabel: string;
  item: MediaItem;
  fontSize: number;
  lineHeight: number;
  paragraphGap: number;
  horizontalPadding: number;
  columnCount: 1 | 2;
  theme: NovelTheme;
  interactive: boolean;
  onPreviewImage: (url: string) => void;
}) {
  const colors = () => novelThemeClasses(props.theme);
  const titleFontSize = () => Math.max(props.fontSize + 4, 22);
  const titleLineHeight = () => Math.round(titleFontSize() * 1.35);

  const renderFragment = (frag: PageFragment) => {
    if (frag.kind === "title") {
      return (
        <Text
          class={`font-semibold ${colors().text}`}
          style={{
            fontSize: titleFontSize(),
            lineHeight: titleLineHeight(),
            marginBottom: props.paragraphGap,
          }}
        >
          {frag.text}
        </Text>
      );
    }
    if (frag.kind === "image") {
      return (
        <View class="items-center gap-1.5 py-1" style={{ marginBottom: props.paragraphGap }}>
          <View class="w-full" style={{ height: frag.height }}>
            <CachedImage
              url={frag.url}
              referer={frag.referer ?? props.item.coverReferer}
              class="w-full h-full rounded-md"
              objectFit="contain"
            />
          </View>
          {frag.caption ? (
            <Text class={`text-xs text-center ${colors().muted}`}>{frag.caption}</Text>
          ) : null}
          {props.interactive ? (
            <Button
              variant="ghost"
              size="sm"
              onPress={() => props.onPreviewImage(frag.url)}
            >
              {t("reader.illustration.switchOriginal")}
            </Button>
          ) : null}
        </View>
      );
    }
    return (
      <Text
        class={colors().text}
        style={{
          fontSize: props.fontSize,
          lineHeight: props.lineHeight,
          marginBottom: props.paragraphGap,
        }}
      >
        {frag.text}
      </Text>
    );
  };

  const renderColumn = (col: PageColumn) => (
    <View class="flex-1 overflow-hidden">
      {col.fragments.map((frag) => renderFragment(frag))}
    </View>
  );

  return (
    <View class={`flex-1 w-full h-full ${colors().surface}`}>
      <View
        class="w-full flex-row items-center justify-between"
        style={{
          height: NOVEL_HEADER_HEIGHT,
          paddingLeft: props.horizontalPadding,
          paddingRight: props.horizontalPadding,
        }}
        accessibilityElementsHidden
      >
        <Text class={`text-xs line-clamp-1 ${colors().muted}`}>{props.chapterTitle}</Text>
      </View>

      <View
        class={`flex-1 w-full self-center overflow-hidden ${props.columnCount === 2 ? "max-w-7xl flex-row" : "max-w-3xl"}`}
        style={{
          paddingLeft: props.horizontalPadding,
          paddingRight: props.horizontalPadding,
          paddingTop: 8,
          paddingBottom: 8,
          gap: props.columnCount === 2 ? NOVEL_COLUMN_GAP : 0,
        }}
      >
        {props.page.columns.map((col) => renderColumn(col))}
        {props.columnCount === 2 && props.page.columns.length === 1 ? <View class="flex-1" /> : null}
      </View>

      <View
        class="w-full flex-row items-center justify-between"
        style={{
          height: NOVEL_FOOTER_HEIGHT,
          paddingLeft: props.horizontalPadding,
          paddingRight: props.horizontalPadding,
        }}
        accessibilityElementsHidden
      >
        <Text class={`text-xs tabular-nums ${colors().muted}`}>{props.pageLabel}</Text>
      </View>
    </View>
  );
}

/**
 * Horizontal paged viewport for novels.
 * Native pan + spring drives page transitions; tap left 30% / right 30% turns pages,
 * center 40% toggles the immersive menu.
 */
export function NovelPagedViewport(props: NovelPagedViewportProps) {
  const size = signal({ width: 0, height: 0 });
  const trackPage = () => {
    void props.pageIndex;
    void props.chapterTitle;
  };
  const dragging = linkedSignal(() => {
    trackPage();
    return false;
  });
  const shift = createAnimatedValue(0);

  effect(() => {
    trackPage();
    shift.set(0);
  });
  cleanup(() => shift.set(0));

  function canGo(delta: -1 | 1): boolean {
    if (delta < 0) return props.pageIndex > 0 || props.hasPrevChapter;
    return props.pageIndex < props.pages.length - 1 || props.hasNextChapter;
  }

  function adjacentPage(delta: -1 | 1): { page?: NovelPage; title: string; label: string } {
    const targetIdx = props.pageIndex + delta;
    if (targetIdx >= 0 && targetIdx < props.pages.length) {
      return {
        page: props.pages[targetIdx],
        title: props.chapterTitle,
        label: t("reader.novel.pageOf", { page: targetIdx + 1, total: props.pages.length }),
      };
    }
    if (delta < 0 && props.prevChapterPage) {
      return {
        page: props.prevChapterPage,
        title: props.prevChapterTitle ?? "",
        label: "",
      };
    }
    if (delta > 0 && props.nextChapterPage) {
      return {
        page: props.nextChapterPage,
        title: props.nextChapterTitle ?? "",
        label: "",
      };
    }
    return { page: undefined, title: "", label: "" };
  }

  function handlePress(e: PressEvent) {
    if (dragging()) return;
    const width = size().width;
    const pt = e.position;
    // Keyboard activation (Enter/Space on focused viewport) or unknown position toggles menu.
    if (!width || !pt || (pt.x === 0 && pt.y === 0)) {
      props.onMenu();
      return;
    }
    const fraction = pt.x / width;
    if (fraction < 0.3) {
      props.onRead();
      props.onStep(-1);
    } else if (fraction > 0.7) {
      props.onRead();
      props.onStep(1);
    } else {
      props.onMenu();
    }
  }

  function handlePanStart() {
    props.onRead();
    dragging.set(true);
  }

  async function handlePanEnd({ cancelled, origin, translation, velocity }: PanEvent) {
    const width = size().width;
    const edge = !platform.desktop && (origin.x < 20 || origin.x > windowSize().width - 20);
    const flick = Math.abs(velocity.x) > 500 && velocity.x * translation.x > 0;
    const shouldTurn =
      !cancelled &&
      !edge &&
      width > 0 &&
      Math.abs(translation.x) > Math.abs(translation.y) &&
      (flick || Math.abs(translation.x) > width / 4);
    const delta: -1 | 1 = translation.x < 0 ? 1 : -1;
    const allowed = shouldTurn && canGo(delta);

    if (!reduceMotion()) {
      const target = allowed ? Math.sign(translation.x) * width : 0;
      const { finished } = await shift.spring(target, MOTION.spring);
      if (!finished) return;
    }

    shift.set(0);
    dragging.set(false);
    if (allowed) props.onStep(delta);
  }

  const currentPage = () => props.pages[props.pageIndex] ?? props.pages[0];
  const currentLabel = () => {
    const total = Math.max(1, props.pages.length);
    const current = Math.min(total, props.pageIndex + 1);
    const pct = Math.round((current / total) * 100);
    return `${t("reader.novel.pageOf", { page: current, total })}  ·  ${pct}%`;
  };
  const colors = () => novelThemeClasses(props.theme);

  return (
    <View
      testID="novel-paged-viewport"
      focusable
      accessibilityLabel={t("reader.novel.menu")}
      class={`flex-1 w-full overflow-hidden focus-visible:ring-2 focus-visible:ring-ring ${colors().surface}`}
      onLayout={({ bounds }) => {
        const { width, height } = bounds.size;
        if (width > 0 && height > 0) {
          size.set({ width, height });
          props.onViewportSize(width, height);
        }
      }}
      onPress={handlePress}
      pan={{ x: shift }}
      onPanStart={handlePanStart}
      onPanEnd={(e) => void handlePanEnd(e)}
    >
      {dragging() && size().width > 0 ? (
        <View
          class="flex-1 flex-row"
          style={{
            width: size().width * 3,
            marginLeft: -size().width,
            transform: [{ translateX: shift }],
          }}
        >
          <View style={{ width: size().width, height: size().height }}>
            {adjacentPage(-1).page ? (
              <PageContent
                page={adjacentPage(-1).page!}
                chapterTitle={adjacentPage(-1).title}
                pageLabel={adjacentPage(-1).label}
                item={props.item}
                fontSize={props.fontSize}
                lineHeight={props.lineHeight}
                paragraphGap={props.paragraphGap}
                horizontalPadding={props.horizontalPadding}
                columnCount={props.columnCount}
                theme={props.theme}
                interactive={false}
                onPreviewImage={props.onPreviewImage}
              />
            ) : null}
          </View>
          <View style={{ width: size().width, height: size().height }}>
            {currentPage() ? (
              <PageContent
                page={currentPage()!}
                chapterTitle={props.chapterTitle}
                pageLabel={currentLabel()}
                item={props.item}
                fontSize={props.fontSize}
                lineHeight={props.lineHeight}
                paragraphGap={props.paragraphGap}
                horizontalPadding={props.horizontalPadding}
                columnCount={props.columnCount}
                theme={props.theme}
                interactive={false}
                onPreviewImage={props.onPreviewImage}
              />
            ) : null}
          </View>
          <View style={{ width: size().width, height: size().height }}>
            {adjacentPage(1).page ? (
              <PageContent
                page={adjacentPage(1).page!}
                chapterTitle={adjacentPage(1).title}
                pageLabel={adjacentPage(1).label}
                item={props.item}
                fontSize={props.fontSize}
                lineHeight={props.lineHeight}
                paragraphGap={props.paragraphGap}
                horizontalPadding={props.horizontalPadding}
                columnCount={props.columnCount}
                theme={props.theme}
                interactive={false}
                onPreviewImage={props.onPreviewImage}
              />
            ) : null}
          </View>
        </View>
      ) : currentPage() ? (
        <PageContent
          page={currentPage()!}
          chapterTitle={props.chapterTitle}
          pageLabel={currentLabel()}
          item={props.item}
          fontSize={props.fontSize}
          lineHeight={props.lineHeight}
          paragraphGap={props.paragraphGap}
          horizontalPadding={props.horizontalPadding}
          columnCount={props.columnCount}
          theme={props.theme}
          interactive
          onPreviewImage={props.onPreviewImage}
        />
      ) : null}
    </View>
  );
}
