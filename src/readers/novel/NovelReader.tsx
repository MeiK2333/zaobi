import { computed, Scroll, signal, Text, View } from "nsh";
import { AdultContentNotice } from "../../components/AdultContentNotice";
import { CachedImage } from "../../components/CachedImage";
import { confirmAdultContent, isAdultContentConfirmed } from "../../core/adultContent";
import { t } from "../../core/i18n";
import { readerSettings, recordReadHistory, updateReaderSettings } from "../../core/store";
import type { Chapter, MediaItem, NovelBlock, NovelTheme } from "../../core/types";
import { getSource } from "../../sources/registry";
import {
  ADULT_CONTENT_CONFIRMATION,
  NOVEL_CONTENT_EMPTY,
} from "../../sources/types";
import { requestErrorCode, requestErrorMessage } from "../../core/errors";
import { Button, Dialog, Empty, Separator, Sheet, Spinner, Toggle, ToggleGroup } from "../../ui";

export interface NovelReaderProps {
  item: MediaItem;
  chapters: Chapter[];
  initialChapterIndex: number;
  /** Optional preloaded blocks (used in offline tests). */
  preloadedBlocks?: NovelBlock[];
  onClose: () => void;
}

export function NovelReader(props: NovelReaderProps) {
  const chapterIndex = signal(props.initialChapterIndex);
  const blocks = signal<NovelBlock[]>(props.preloadedBlocks ?? []);
  const loading = signal(!props.preloadedBlocks);
  const error = signal<{ message: string; code?: string } | null>(null);
  const settingsOpen = signal(false);
  const previewImageUrl = signal<string | null>(null);
  let loadRunId = 0;

  const currentChapter = computed(() => props.chapters[chapterIndex()]);
  const settings = computed(() => readerSettings());
  const sourceName = computed(() => getSource(props.item.sourceId)?.name ?? props.item.sourceId);
  const adultConfirmationRequired = computed(
    () => error()?.code === ADULT_CONTENT_CONFIRMATION,
  );
  const errorText = computed(() =>
    error()?.code === NOVEL_CONTENT_EMPTY
      ? t("reader.novel.contentUnavailable")
      : (error()?.message ?? ""),
  );

  const surfaceClass = computed(() => {
    switch (settings().novelTheme) {
      case "paper":
        return "bg-card";
      case "sepia":
        return "bg-secondary";
      case "night":
        return "bg-muted";
      default:
        return "bg-background";
    }
  });

  async function loadChapter(idx: number) {
    const ch = props.chapters[idx];
    if (!ch) return;
    if (props.preloadedBlocks && idx === props.initialChapterIndex) {
      blocks.set(props.preloadedBlocks);
      loading.set(false);
      void recordReadHistory({
        item: props.item,
        chapterId: ch.id,
        chapterTitle: ch.title,
        position: { kind: "novel", scrollY: 0, blockIndex: 0 },
      }).catch(() => undefined);
      return;
    }

    const source = getSource(props.item.sourceId);
    if (!source?.getNovelContent) {
      error.set({ message: t("reader.unsupportedSource") });
      loading.set(false);
      return;
    }

    const run = ++loadRunId;
    loading.set(true);
    error.set(null);
    try {
      const content = await source.getNovelContent(ch.externalId, {
        adultContentConfirmed: isAdultContentConfirmed(props.item.id),
      });
      if (run !== loadRunId) return;
      blocks.set(content);
      void recordReadHistory({
        item: props.item,
        chapterId: ch.id,
        chapterTitle: ch.title,
        position: { kind: "novel", scrollY: 0, blockIndex: 0 },
      }).catch(() => undefined);
    } catch (err) {
      if (run !== loadRunId) return;
      error.set({
        message: requestErrorMessage(err),
        code: requestErrorCode(err),
      });
    } finally {
      if (run === loadRunId) loading.set(false);
    }
  }

  function switchChapter(nextIdx: number) {
    if (nextIdx < 0 || nextIdx >= props.chapters.length) return;
    chapterIndex.set(nextIdx);
    void loadChapter(nextIdx);
  }

  function handleConfirmAdultContent() {
    confirmAdultContent(props.item.id);
    void loadChapter(chapterIndex());
  }

  function adjustFontSize(delta: number) {
    const next = Math.min(28, Math.max(14, settings().novelFontSize + delta));
    void updateReaderSettings({ novelFontSize: next });
  }

  function adjustLineHeight(delta: number) {
    const next = Math.round(Math.min(2.4, Math.max(1.3, settings().novelLineHeight + delta)) * 100) / 100;
    void updateReaderSettings({ novelLineHeight: next });
  }

  function adjustParagraphGap(delta: number) {
    const next = Math.min(32, Math.max(8, settings().novelParagraphGap + delta));
    void updateReaderSettings({ novelParagraphGap: next });
  }

  function setTheme(theme: NovelTheme) {
    void updateReaderSettings({ novelTheme: theme });
  }

  void loadChapter(props.initialChapterIndex);

  return (
    <View class={`flex-1 w-full ${surfaceClass()}`}>
      <View class="px-4 py-3 flex-row items-center justify-between gap-2 bg-card border-b border-border">
        <View class="flex-row items-center gap-2 flex-1">
          <Button testID="novel-reader-back" variant="outline" size="sm" onPress={props.onClose}>
            {t("common.back")}
          </Button>
          <View class="flex-1">
            <Text class="text-sm font-semibold text-foreground line-clamp-1">{props.item.title}</Text>
            <Text class="text-xs text-muted-foreground line-clamp-1">
              {currentChapter()?.title ?? ""}
            </Text>
          </View>
        </View>

        <Button
          testID="novel-open-settings"
          variant="outline"
          size="sm"
          leadingIcon="settings"
          onPress={() => settingsOpen.set(true)}
        >
          {t("reader.novel.typography")}
        </Button>
      </View>

      {loading() ? (
        <View class="flex-1 items-center justify-center gap-2">
          <Spinner />
          <Text class="text-sm text-muted-foreground">{t("ui.spinner.loading")}</Text>
        </View>
      ) : error() ? (
        adultConfirmationRequired() ? (
          <AdultContentNotice sourceName={sourceName()} onConfirm={handleConfirmAdultContent} />
        ) : (
          <Empty
            icon="alert-circle"
            title={t("reader.loadFailed")}
            description={errorText()}
            action={
              <Button variant="outline" onPress={() => void loadChapter(chapterIndex())}>
                {t("startup.action.retry")}
              </Button>
            }
          />
        )
      ) : (
        <Scroll
          testID="novel-scroll"
          class="flex-1 w-full"
          onScrollEnd={({ offset }) => {
            const ch = currentChapter();
            if (!ch) return;
            void recordReadHistory({
              item: props.item,
              chapterId: ch.id,
              chapterTitle: ch.title,
              position: { kind: "novel", scrollY: Math.round(offset.y), blockIndex: 0 },
            }).catch(() => undefined);
          }}
        >
          <View
            class="w-full max-w-3xl self-center py-6"
            style={{
              paddingLeft: settings().novelHorizontalPadding,
              paddingRight: settings().novelHorizontalPadding,
              gap: settings().novelParagraphGap,
            }}
          >
            <Text class="text-xl font-semibold text-foreground">
              {currentChapter()?.title ?? props.item.title}
            </Text>

            {blocks().map((block) =>
              block.type === "text" ? (
                <Text
                  class="text-foreground"
                  style={{
                    fontSize: settings().novelFontSize,
                    lineHeight: Math.round(settings().novelFontSize * settings().novelLineHeight),
                  }}
                >
                  {block.text}
                </Text>
              ) : (
                <View class="items-center gap-2 py-2">
                  <CachedImage
                    url={block.url}
                    referer={block.referer ?? props.item.coverReferer}
                    class="w-full max-w-xl h-72 rounded-md"
                    objectFit="contain"
                  />
                  {block.caption ? (
                    <Text class="text-xs text-muted-foreground text-center">{block.caption}</Text>
                  ) : null}
                  <Button
                    variant="ghost"
                    size="sm"
                    onPress={() => previewImageUrl.set(block.url)}
                  >
                    {t("reader.illustration.switchOriginal")}
                  </Button>
                </View>
              ),
            )}

            <Separator />

            <View class="flex-row items-center justify-between gap-3 pt-2">
              <Button
                testID="novel-prev-chapter"
                variant="outline"
                disabled={chapterIndex() <= 0}
                onPress={() => switchChapter(chapterIndex() - 1)}
              >
                {t("reader.novel.prevChapter")}
              </Button>
              <Text class="text-xs text-muted-foreground tabular-nums">
                {`${chapterIndex() + 1} / ${Math.max(1, props.chapters.length)}`}
              </Text>
              <Button
                testID="novel-next-chapter"
                variant="primary"
                disabled={chapterIndex() >= props.chapters.length - 1}
                onPress={() => switchChapter(chapterIndex() + 1)}
              >
                {t("reader.novel.nextChapter")}
              </Button>
            </View>
          </View>
        </Scroll>
      )}

      <Sheet
        open={settingsOpen()}
        onOpenChange={({ open }) => settingsOpen.set(open)}
        title={t("reader.novel.typographyTitle")}
        description={t("reader.novel.typographyDescription")}
      >
        <View class="gap-4">
          <View class="flex-row items-center justify-between gap-3">
            <Text class="text-sm font-medium text-foreground">{t("reader.novel.fontSize")}</Text>
            <View class="flex-row items-center gap-2">
              <Button testID="novel-font-dec" variant="outline" size="sm" onPress={() => adjustFontSize(-2)}>
                A-
              </Button>
              <Text testID="novel-font-value" class="text-sm text-foreground tabular-nums">
                {`${settings().novelFontSize}pt`}
              </Text>
              <Button testID="novel-font-inc" variant="outline" size="sm" onPress={() => adjustFontSize(2)}>
                A+
              </Button>
            </View>
          </View>

          <View class="flex-row items-center justify-between gap-3">
            <Text class="text-sm font-medium text-foreground">{t("reader.novel.lineHeight")}</Text>
            <View class="flex-row items-center gap-2">
              <Button variant="outline" size="sm" onPress={() => adjustLineHeight(-0.15)}>
                -
              </Button>
              <Text class="text-sm text-foreground tabular-nums">
                {settings().novelLineHeight.toFixed(2)}
              </Text>
              <Button variant="outline" size="sm" onPress={() => adjustLineHeight(0.15)}>
                +
              </Button>
            </View>
          </View>

          <View class="flex-row items-center justify-between gap-3">
            <Text class="text-sm font-medium text-foreground">{t("reader.novel.paragraphGap")}</Text>
            <View class="flex-row items-center gap-2">
              <Button variant="outline" size="sm" onPress={() => adjustParagraphGap(-4)}>
                -
              </Button>
              <Text class="text-sm text-foreground tabular-nums">
                {`${settings().novelParagraphGap}pt`}
              </Text>
              <Button variant="outline" size="sm" onPress={() => adjustParagraphGap(4)}>
                +
              </Button>
            </View>
          </View>

          <View class="gap-2">
            <Text class="text-sm font-medium text-foreground">{t("reader.novel.theme")}</Text>
            <ToggleGroup accessibilityLabel={t("reader.novel.theme")}>
              <Toggle
                testID="novel-theme-system"
                label={t("appearance.system")}
                pressed={settings().novelTheme === "system"}
                onChange={() => setTheme("system")}
              />
              <Toggle
                testID="novel-theme-paper"
                label={t("reader.novel.themePaper")}
                pressed={settings().novelTheme === "paper"}
                onChange={() => setTheme("paper")}
              />
              <Toggle
                testID="novel-theme-sepia"
                label={t("reader.novel.themeSepia")}
                pressed={settings().novelTheme === "sepia"}
                onChange={() => setTheme("sepia")}
              />
              <Toggle
                testID="novel-theme-night"
                label={t("reader.novel.themeNight")}
                pressed={settings().novelTheme === "night"}
                onChange={() => setTheme("night")}
              />
            </ToggleGroup>
          </View>
        </View>
      </Sheet>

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
