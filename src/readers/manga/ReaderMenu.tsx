import { computed, Image, List, type ListRef, platform, Scroll, signal, Text, View, windowSize } from "nsh";
import { titleBar } from "nsh/desktop";
import { getCachedResolvedImage } from "../../core/bridge";
import { t } from "../../core/i18n";
import type { Chapter, ImageAsset, MangaPreferences, MediaItem } from "../../core/types";
import { rewritePixivImageUrl } from "../../sources/pixivImage";
import { Button, IconButton, ListItem, Sheet, Slider, Surface, Switch, Toggle, ToggleGroup, Tooltip } from "../../ui";

interface ReaderMenuProps {
  item: MediaItem;
  chapters: Chapter[];
  chapter: number;
  pages: ImageAsset[];
  page: number;
  /** Number of paged stops, including a double spread as one stop. */
  positions?: number;
  progress: number;
  previewPage: (progress: number) => number;
  settings: MangaPreferences;
  onSettings: (settings: MangaPreferences) => void;
  onDefault: () => void;
  onSeek: (progress: number) => void;
  onChapter: (index: number) => void;
  onClose: () => void;
  onHide: () => void;
  onStep: (delta: number) => void;
  zoomed: boolean;
  onResetZoom: () => void;
  onPanel: (open: boolean) => void;
}

// Never resolve a remote URL just because the thumb passed over a page.
function previewSource(asset?: ImageAsset) {
  if (!asset) return;
  for (const url of [asset.thumbUrl, asset.url]) {
    if (!url) continue;
    if (/^(file:|asset:|data:)/.test(url)) return url;
    const cached = getCachedResolvedImage(rewritePixivImageUrl(url));
    if (cached) return cached.fileUrl;
  }
}

function Directory(props: { chapters: Chapter[]; chapter: number; onSelect: (index: number) => void }) {
  const reverse = signal(false);
  const ordered = computed(() => reverse() ? props.chapters.slice().reverse() : props.chapters);
  const indexFor = (i: number) => reverse() ? props.chapters.length - 1 - i : i;
  let list: ListRef | undefined;
  const locate = () => list?.scrollToIndex({ index: Math.max(0, indexFor(props.chapter) - 1), animated: false });
  return (
    <View class="gap-2 flex-1">
      <View class="flex-row items-center gap-3 flex-wrap">
        <Switch class="min-h-12" checked={reverse()} label={t("reader.manga.reverse")}
          onChange={({ checked }) => { reverse.set(checked); queueMicrotask(locate); }} />
        <Button variant="ghost" onPress={locate}>
          {t("reader.manga.current")}
        </Button>
      </View>
      <List ref={node => { list = node; }}
        class="flex-1 w-full" each={ordered()} keyExtractor={entry => entry.id}
        estimatedItemSize={platform.desktop ? 36 : 48} initialScrollIndex={Math.max(0, indexFor(props.chapter) - 1)}>
        {(entry, i) => (
          <ListItem testID={`manga-chapter-${entry().id}`} title={entry().title}
            selected={indexFor(i()) === props.chapter}
            trailingText={indexFor(i()) === props.chapter ? t("reader.manga.current") : undefined}
            onPress={() => props.onSelect(indexFor(i()))} />
        )}
      </List>
    </View>
  );
}

/** Floating controls. The reader owns navigation and preferences; dragging only changes the local preview. */
export function ReaderMenu(props: ReaderMenuProps) {
  const panel = signal<"directory" | "settings" | null>(null);
  const setPanel = (value: "directory" | "settings" | null) => {
    panel.set(value);
    props.onPanel(value !== null);
  };
  const preview = signal<number | null>(null);
  const shownPage = computed(() => preview() === null ? props.page : props.previewPage(preview()!));
  const image = computed(() => preview() === null ? undefined : previewSource(props.pages[shownPage()]));
  const strip = () => props.settings.mode === "webtoon";
  const stops = () => props.positions ?? props.pages.length;
  const rtl = () => !strip() && props.settings.rtl;
  const controlSize = platform.desktop ? "md" : "lg";
  const toggleClass = platform.desktop ? "" : "min-h-12";
  const change = (patch: Partial<MangaPreferences>) => props.onSettings({ ...props.settings, ...patch });
  const step = (side: -1 | 1) => {
    const next = () => rtl() ? side === -1 : side === 1;
    const label = () => next() ? t("reader.nextPage") : t("reader.prevPage");
    return (
      <IconButton icon={side === -1 ? "chevron-left" : "chevron-right"} size={controlSize}
        testID={next() ? "manga-next-page" : "manga-prev-page"} accessibilityLabel={label()} tooltip={<Tooltip text={label()} />}
        disabled={props.zoomed || !props.pages.length || (next()
          ? props.chapter === props.chapters.length - 1 && props.page >= (strip() ? props.pages.length - 1 : props.previewPage(1))
          : props.chapter === 0 && props.page === 0)}
        onPress={() => props.onStep(next() ? 1 : -1)} />
    );
  };
  const hasTitleBar = () => platform.desktop && titleBar().height > 0;
  return (
    <View class="absolute inset-0" style={{ pointerEvents: "box-none" }}>
      <Surface variant="flat" class="absolute inset-x-0 top-0 border-b border-border">
        {hasTitleBar() ? (
          <View desktop={{ windowDrag: true }} style={{ height: titleBar().height }} class="w-full" />
        ) : null}
        <View desktop={{ windowDrag: true }} class="flex-row items-center gap-2 px-3 py-2">
          <Button
            variant="ghost"
            size={controlSize}
            leadingIcon="chevron-left"
            testID="manga-reader-back"
            onPress={props.onClose}
          >
            {t("common.back")}
          </Button>
          <View class="flex-1 min-w-0">
            <Text class="text-sm font-semibold text-foreground line-clamp-1">{props.item.title}</Text>
            <Text class="text-xs text-muted-foreground line-clamp-1">{props.chapters[props.chapter]?.title ?? ""}</Text>
          </View>
          <IconButton icon="x" size={controlSize} accessibilityLabel={t("reader.manga.hide")} tooltip={<Tooltip text={t("reader.manga.hide")} />} onPress={props.onHide} />
        </View>
      </Surface>
      <Surface variant="flat" class="absolute inset-x-0 bottom-0 items-center gap-2 px-3 py-2 border-t border-border">
        {image() ? <Image testID="manga-page-preview" src={image()!} class="absolute bottom-full left-0 right-0 mx-auto w-24 h-32"
          style={{ objectFit: "contain", pointerEvents: "none" }} accessibilityElementsHidden /> : null}
        <View class="w-full max-w-2xl flex-row items-center gap-2">
          {step(-1)}
          <View class="flex-1">
            <Slider testID="manga-progress" accessibilityLabel={t("reader.manga.progress")}
              min={0} max={1} step={strip() ? 0 : 1 / Math.max(1, stops() - 1)}
              value={preview() ?? props.progress} disabled={!props.pages.length || (!strip() && stops() <= 1)}
              onChange={({ value }) => preview.set(value)}
              onChangeEnd={({ value }) => { preview.set(null); props.onSeek(value); }} />
          </View>
          <Text class="text-xs text-foreground tabular-nums">{`${props.pages.length ? shownPage() + 1 : 0} / ${props.pages.length}`}</Text>
          {step(1)}
        </View>
        {props.zoomed ? <Button variant="outline" size={controlSize} onPress={props.onResetZoom}>{t("reader.manga.resetZoom")}</Button> : null}
        <View class="w-full max-w-2xl flex-row items-center justify-center gap-2 flex-wrap">
          <Button variant="ghost" size={controlSize} disabled={props.chapter <= 0} onPress={() => props.onChapter(props.chapter - 1)}>
            {t("reader.novel.prevChapter")}
          </Button>
          <Button
            variant="ghost"
            size={controlSize}
            leadingIcon="book-open"
            testID="manga-directory"
            onPress={() => setPanel("directory")}
          >
            {t("reader.manga.directory")}
          </Button>
          <Button
            variant="ghost"
            size={controlSize}
            leadingIcon="settings"
            testID="manga-settings"
            onPress={() => setPanel("settings")}
          >
            {t("settings.title")}
          </Button>
          <Button variant="ghost" size={controlSize} disabled={props.chapter >= props.chapters.length - 1} onPress={() => props.onChapter(props.chapter + 1)}>
            {t("reader.novel.nextChapter")}
          </Button>
        </View>
      </Surface>
      <Sheet title={t("reader.manga.directory")} open={panel() === "directory"} expandable
        onOpenChange={({ open }) => { if (!open) setPanel(null); }}
        footer={<Button onPress={() => setPanel(null)}>{t("common.done")}</Button>}>
        <Directory chapters={props.chapters} chapter={props.chapter} onSelect={i => {
          setPanel(null);
          if (i !== props.chapter) props.onChapter(i);
        }} />
      </Sheet>
      <Sheet title={t("reader.manga.modeLabel")} open={panel() === "settings"}
        onOpenChange={({ open }) => { if (!open) setPanel(null); }}
        footer={<Button testID="manga-settings-done" onPress={() => setPanel(null)}>{t("common.done")}</Button>}>
        <Scroll style={{ maxHeight: windowSize().height * 0.5 }}>
          <View class="gap-3">
            <ToggleGroup class="flex-wrap" accessibilityLabel={t("reader.manga.modeLabel")}>
              <Toggle class={toggleClass} testID="manga-mode-webtoon" label={t("reader.manga.webtoon")} pressed={strip()} onChange={() => change({ mode: "webtoon" })} />
              <Toggle class={toggleClass} testID="manga-mode-single" label={t("reader.manga.single")} pressed={props.settings.mode === "single"} onChange={() => change({ mode: "single" })} />
              <Toggle class={toggleClass} testID="manga-mode-double" label={t("reader.manga.double")} pressed={props.settings.mode === "double"} onChange={() => change({ mode: "double" })} />
            </ToggleGroup>
            {!strip() ? (
              <ToggleGroup class="flex-wrap" accessibilityLabel={t("reader.manga.direction")}>
                <Toggle class={toggleClass} testID="manga-mode-ltr" label={t("reader.manga.ltr")} pressed={!rtl()} onChange={() => change({ rtl: false })} />
                <Toggle class={toggleClass} testID="manga-mode-rtl" label={t("reader.manga.rtl")} pressed={rtl()} onChange={() => change({ rtl: true })} />
              </ToggleGroup>
            ) : null}
            {props.settings.mode === "double" ? (
              <Switch class={toggleClass} checked={props.settings.offset} label={t("reader.manga.offset")} onChange={({ checked }) => change({ offset: checked })} />
            ) : null}
            <Button class={toggleClass} variant="outline" onPress={props.onDefault}>{t("reader.manga.setDefault")}</Button>
          </View>
        </Scroll>
      </Sheet>
    </View>
  );
}
