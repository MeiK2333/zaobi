import { computed, List, type ListRef, platform, Scroll, signal, Text, View, windowSize } from "nsh";
import { titleBar } from "nsh/desktop";
import { t } from "../../core/i18n";
import type { Chapter, MediaItem, NovelReadMode, NovelTheme, ReaderSettings } from "../../core/types";
import {
  Button,
  IconButton,
  ListItem,
  Sheet,
  Slider,
  Surface,
  Switch,
  Toggle,
  ToggleGroup,
  Tooltip,
} from "../../ui";

export interface NovelReaderMenuProps {
  item: MediaItem;
  chapters: Chapter[];
  chapterIndex: number;
  settings: ReaderSettings;
  progress: number;
  progressLabel: string;
  canSeek: boolean;
  seekStep: number;
  canTranslate: boolean;
  translationDisabled: boolean;
  translationLabel: string;
  translationTooltip: string;
  onTranslate: () => void;
  onSeek: (progress: number) => void;
  onChapter: (index: number) => void;
  onClose: () => void;
  onHide: () => void;
  onUpdateSettings: (patch: Partial<ReaderSettings>) => void;
  onPanelChange: (open: boolean) => void;
}

function NovelDirectory(props: {
  chapters: Chapter[];
  chapterIndex: number;
  onSelect: (index: number) => void;
}) {
  const reverse = signal(false);
  const ordered = computed(() => (reverse() ? props.chapters.slice().reverse() : props.chapters));
  const indexFor = (i: number) => (reverse() ? props.chapters.length - 1 - i : i);
  let list: ListRef | undefined;
  const locate = () =>
    list?.scrollToIndex({ index: Math.max(0, indexFor(props.chapterIndex) - 1), animated: false });

  return (
    <View class="gap-2 flex-1">
      <View class="flex-row items-center gap-3 flex-wrap">
        <Switch
          class="min-h-12"
          checked={reverse()}
          label={t("reader.manga.reverse")}
          onChange={({ checked }) => {
            reverse.set(checked);
            queueMicrotask(locate);
          }}
        />
        <Button variant="ghost" onPress={locate}>
          {t("reader.manga.current")}
        </Button>
      </View>
      <List
        ref={(node) => {
          list = node;
        }}
        class="flex-1 w-full"
        each={ordered()}
        keyExtractor={(entry) => entry.id}
        estimatedItemSize={platform.desktop ? 36 : 48}
        initialScrollIndex={Math.max(0, indexFor(props.chapterIndex) - 1)}
      >
        {(entry, i) => (
          <ListItem
            testID={`novel-chapter-${entry().id}`}
            title={entry().title}
            selected={indexFor(i()) === props.chapterIndex}
            trailingText={indexFor(i()) === props.chapterIndex ? t("reader.manga.current") : undefined}
            onPress={() => props.onSelect(indexFor(i()))}
          />
        )}
      </List>
    </View>
  );
}

/** Floating overlay controls for the novel reader. */
export function NovelReaderMenu(props: NovelReaderMenuProps) {
  const panel = signal<"directory" | "settings" | null>(null);
  const preview = signal<number | null>(null);
  const controlSize = platform.desktop ? "md" : "lg";
  const toggleClass = platform.desktop ? "" : "min-h-12";

  function setPanel(next: "directory" | "settings" | null) {
    panel.set(next);
    props.onPanelChange(next !== null);
  }

  function adjustFontSize(delta: number) {
    const next = Math.min(28, Math.max(14, props.settings.novelFontSize + delta));
    props.onUpdateSettings({ novelFontSize: next });
  }

  function adjustLineHeight(delta: number) {
    const next = Math.round(Math.min(2.4, Math.max(1.3, props.settings.novelLineHeight + delta)) * 100) / 100;
    props.onUpdateSettings({ novelLineHeight: next });
  }

  function adjustParagraphGap(delta: number) {
    const next = Math.min(32, Math.max(8, props.settings.novelParagraphGap + delta));
    props.onUpdateSettings({ novelParagraphGap: next });
  }

  function adjustHorizontalPadding(delta: number) {
    const next = Math.min(48, Math.max(12, props.settings.novelHorizontalPadding + delta));
    props.onUpdateSettings({ novelHorizontalPadding: next });
  }

  function setMode(mode: NovelReadMode) {
    props.onUpdateSettings({ novelMode: mode });
  }

  function setTheme(theme: NovelTheme) {
    props.onUpdateSettings({ novelTheme: theme });
  }

  const currentChapterTitle = () => props.chapters[props.chapterIndex]?.title ?? "";
  const isPaged = () => props.settings.novelMode === "paged";
  const hasTitleBar = () => platform.desktop && titleBar().height > 0;

  return (
    <View class="absolute inset-0" style={{ pointerEvents: "box-none" }}>
      {/* Top floating bar */}
      <Surface variant="flat" class="absolute inset-x-0 top-0 border-b border-border">
        {hasTitleBar() ? (
          <View desktop={{ windowDrag: true }} style={{ height: titleBar().height }} class="w-full" />
        ) : null}
        <View
          desktop={{ windowDrag: true }}
          class="flex-row flex-wrap items-center justify-between gap-2 px-3 py-2"
        >
          <View class="flex-row items-center gap-2 flex-1 min-w-36">
            <Button
              testID="novel-reader-back"
              variant="ghost"
              size={controlSize}
              leadingIcon="chevron-left"
              onPress={props.onClose}
            >
              {t("common.back")}
            </Button>
            <View class="flex-1 min-w-0">
              <Text class="text-sm font-semibold text-foreground line-clamp-1">{props.item.title}</Text>
              <Text class="text-xs text-muted-foreground line-clamp-1">{currentChapterTitle()}</Text>
            </View>
          </View>

          <View class="flex-row items-center gap-1.5">
            {props.canTranslate ? (
              <Button
                testID="novel-translate-btn"
                variant="outline"
                size={platform.desktop ? "sm" : "md"}
                disabled={props.translationDisabled}
                tooltip={<Tooltip text={props.translationTooltip} />}
                onPress={props.onTranslate}
              >
                {props.translationLabel}
              </Button>
            ) : null}
            <IconButton
              icon="x"
              size={controlSize}
              testID="novel-menu-hide"
              accessibilityLabel={t("reader.novel.hide")}
              tooltip={<Tooltip text={t("reader.novel.hide")} />}
              onPress={props.onHide}
            />
          </View>
        </View>
      </Surface>

      {/* Bottom floating bar */}
      <Surface
        variant="flat"
        class="absolute inset-x-0 bottom-0 items-center gap-2 px-3 py-2 border-t border-border"
      >
        <View class="w-full max-w-2xl flex-row items-center gap-2">
          <Button
            testID="novel-prev-chapter"
            variant="ghost"
            size={controlSize}
            disabled={props.chapterIndex <= 0}
            onPress={() => props.onChapter(props.chapterIndex - 1)}
          >
            {t("reader.novel.prevChapter")}
          </Button>
          <View class="flex-1">
            <Slider
              testID="novel-progress"
              accessibilityLabel={t("reader.novel.chapterProgress")}
              min={0}
              max={1}
              step={props.seekStep}
              value={preview() ?? props.progress}
              disabled={!props.canSeek}
              onChange={({ value }) => preview.set(value)}
              onChangeEnd={({ value }) => {
                preview.set(null);
                props.onSeek(value);
              }}
            />
          </View>
          <Text class="text-xs text-foreground tabular-nums">{props.progressLabel}</Text>
          <Button
            testID="novel-next-chapter"
            variant="ghost"
            size={controlSize}
            disabled={props.chapterIndex >= props.chapters.length - 1}
            onPress={() => props.onChapter(props.chapterIndex + 1)}
          >
            {t("reader.novel.nextChapter")}
          </Button>
        </View>

        <View class="w-full max-w-2xl flex-row items-center justify-center gap-2 flex-wrap">
          <Button
            testID="novel-directory"
            variant="ghost"
            size={controlSize}
            leadingIcon="book-open"
            onPress={() => setPanel("directory")}
          >
            {t("reader.novel.directory")}
          </Button>
          <Button
            testID="novel-toggle-mode"
            variant="ghost"
            size={controlSize}
            leadingIcon="panels"
            onPress={() => setMode(isPaged() ? "scroll" : "paged")}
          >
            {isPaged() ? t("reader.novel.modeScroll") : t("reader.novel.modePaged")}
          </Button>
          <Button
            testID="novel-open-settings"
            variant="ghost"
            size={controlSize}
            leadingIcon="settings"
            onPress={() => setPanel("settings")}
          >
            {t("reader.novel.typography")}
          </Button>
        </View>
      </Surface>

      {/* Chapter directory sheet */}
      <Sheet
        title={t("reader.novel.directory")}
        open={panel() === "directory"}
        expandable
        onOpenChange={({ open }) => {
          if (!open) setPanel(null);
        }}
        footer={<Button onPress={() => setPanel(null)}>{t("common.done")}</Button>}
      >
        <NovelDirectory
          chapters={props.chapters}
          chapterIndex={props.chapterIndex}
          onSelect={(i) => {
            setPanel(null);
            if (i !== props.chapterIndex) props.onChapter(i);
          }}
        />
      </Sheet>

      {/* Typography & reading theme sheet */}
      <Sheet
        open={panel() === "settings"}
        onOpenChange={({ open }) => {
          if (!open) setPanel(null);
        }}
        title={t("reader.novel.typographyTitle")}
        description={t("reader.novel.typographyDescription")}
        footer={
          <Button testID="novel-settings-done" onPress={() => setPanel(null)}>
            {t("common.done")}
          </Button>
        }
      >
        <Scroll style={{ maxHeight: windowSize().height * 0.55 }}>
          <View class="gap-4 pb-2">
            <View class="gap-2">
              <Text class="text-sm font-medium text-foreground">{t("reader.novel.mode")}</Text>
              <ToggleGroup class="flex-wrap" accessibilityLabel={t("reader.novel.mode")}>
                <Toggle
                  class={toggleClass}
                  testID="novel-mode-paged"
                  label={t("reader.novel.modePaged")}
                  pressed={isPaged()}
                  onChange={() => setMode("paged")}
                />
                <Toggle
                  class={toggleClass}
                  testID="novel-mode-scroll"
                  label={t("reader.novel.modeScroll")}
                  pressed={!isPaged()}
                  onChange={() => setMode("scroll")}
                />
              </ToggleGroup>
            </View>

            <View class="flex-row items-center justify-between gap-3">
              <Text class="text-sm font-medium text-foreground">{t("reader.novel.fontSize")}</Text>
              <View class="flex-row items-center gap-2">
                <IconButton
                  testID="novel-font-dec"
                  icon="minus"
                  variant="outline"
                  size="sm"
                  accessibilityLabel={`${t("reader.novel.fontSize")} -`}
                  onPress={() => adjustFontSize(-2)}
                />
                <Text testID="novel-font-value" class="text-sm text-foreground tabular-nums">
                  {`${props.settings.novelFontSize}pt`}
                </Text>
                <IconButton
                  testID="novel-font-inc"
                  icon="plus"
                  variant="outline"
                  size="sm"
                  accessibilityLabel={`${t("reader.novel.fontSize")} +`}
                  onPress={() => adjustFontSize(2)}
                />
              </View>
            </View>

            <View class="flex-row items-center justify-between gap-3">
              <Text class="text-sm font-medium text-foreground">{t("reader.novel.lineHeight")}</Text>
              <View class="flex-row items-center gap-2">
                <IconButton
                  icon="minus"
                  variant="outline"
                  size="sm"
                  accessibilityLabel={`${t("reader.novel.lineHeight")} -`}
                  onPress={() => adjustLineHeight(-0.15)}
                />
                <Text class="text-sm text-foreground tabular-nums">
                  {props.settings.novelLineHeight.toFixed(2)}
                </Text>
                <IconButton
                  icon="plus"
                  variant="outline"
                  size="sm"
                  accessibilityLabel={`${t("reader.novel.lineHeight")} +`}
                  onPress={() => adjustLineHeight(0.15)}
                />
              </View>
            </View>

            <View class="flex-row items-center justify-between gap-3">
              <Text class="text-sm font-medium text-foreground">{t("reader.novel.paragraphGap")}</Text>
              <View class="flex-row items-center gap-2">
                <IconButton
                  icon="minus"
                  variant="outline"
                  size="sm"
                  accessibilityLabel={`${t("reader.novel.paragraphGap")} -`}
                  onPress={() => adjustParagraphGap(-4)}
                />
                <Text class="text-sm text-foreground tabular-nums">
                  {`${props.settings.novelParagraphGap}pt`}
                </Text>
                <IconButton
                  icon="plus"
                  variant="outline"
                  size="sm"
                  accessibilityLabel={`${t("reader.novel.paragraphGap")} +`}
                  onPress={() => adjustParagraphGap(4)}
                />
              </View>
            </View>

            <View class="flex-row items-center justify-between gap-3">
              <Text class="text-sm font-medium text-foreground">{t("reader.novel.horizontalPadding")}</Text>
              <View class="flex-row items-center gap-2">
                <IconButton
                  testID="novel-margin-dec"
                  icon="minus"
                  variant="outline"
                  size="sm"
                  accessibilityLabel={`${t("reader.novel.horizontalPadding")} -`}
                  onPress={() => adjustHorizontalPadding(-4)}
                />
                <Text testID="novel-margin-value" class="text-sm text-foreground tabular-nums">
                  {`${props.settings.novelHorizontalPadding}pt`}
                </Text>
                <IconButton
                  testID="novel-margin-inc"
                  icon="plus"
                  variant="outline"
                  size="sm"
                  accessibilityLabel={`${t("reader.novel.horizontalPadding")} +`}
                  onPress={() => adjustHorizontalPadding(4)}
                />
              </View>
            </View>

            <Switch
              class={toggleClass}
              testID="novel-indent-switch"
              checked={props.settings.novelFirstLineIndent}
              label={t("reader.novel.firstLineIndent")}
              onChange={({ checked }) => props.onUpdateSettings({ novelFirstLineIndent: checked })}
            />

            {isPaged() ? (
              <Switch
                class={toggleClass}
                testID="novel-single-col-switch"
                checked={props.settings.novelSingleColumn}
                label={t("reader.novel.singleColumn")}
                onChange={({ checked }) => props.onUpdateSettings({ novelSingleColumn: checked })}
              />
            ) : null}

            <View class="gap-2">
              <Text class="text-sm font-medium text-foreground">{t("reader.novel.theme")}</Text>
              <ToggleGroup class="flex-wrap" accessibilityLabel={t("reader.novel.theme")}>
                <Toggle
                  class={toggleClass}
                  testID="novel-theme-system"
                  label={t("appearance.system")}
                  pressed={props.settings.novelTheme === "system"}
                  onChange={() => setTheme("system")}
                />
                <Toggle
                  class={toggleClass}
                  testID="novel-theme-paper"
                  label={t("reader.novel.themePaper")}
                  pressed={props.settings.novelTheme === "paper"}
                  onChange={() => setTheme("paper")}
                />
                <Toggle
                  class={toggleClass}
                  testID="novel-theme-sepia"
                  label={t("reader.novel.themeSepia")}
                  pressed={props.settings.novelTheme === "sepia"}
                  onChange={() => setTheme("sepia")}
                />
                <Toggle
                  class={toggleClass}
                  testID="novel-theme-green"
                  label={t("reader.novel.themeGreen")}
                  pressed={props.settings.novelTheme === "green"}
                  onChange={() => setTheme("green")}
                />
                <Toggle
                  class={toggleClass}
                  testID="novel-theme-night"
                  label={t("reader.novel.themeNight")}
                  pressed={props.settings.novelTheme === "night"}
                  onChange={() => setTheme("night")}
                />
              </ToggleGroup>
            </View>
          </View>
        </Scroll>
      </Sheet>
    </View>
  );
}
