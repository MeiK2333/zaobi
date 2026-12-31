import { computed, effect, keymap, platform, Scroll, signal, Text, View, windowSize } from "nsh";
import { titleBar } from "nsh/desktop";
import { CachedImage } from "../../components/CachedImage";
import { saveCachedImage, type ResolvedImage } from "../../core/bridge";
import { applyOfflineIllustrationOverrides } from "../../core/downloads";
import { t } from "../../core/i18n";
import { isMediaInLibrary, recordReadHistory, toggleLibraryItem } from "../../core/store";
import type { ImageAsset, MediaItem, NamedRef } from "../../core/types";
import { Button, IconButton, Surface, Toast, Toggle, ToggleGroup, Tooltip } from "../../ui";

export interface IllustrationViewerProps {
  item: MediaItem;
  images: ImageAsset[];
  initialIndex?: number;
  onClose: () => void;
  onSelectAuthor?: (author: NamedRef) => void;
  onSelectTag?: (tag: NamedRef) => void;
}

export function IllustrationViewer(props: IllustrationViewerProps) {
  const resolvedImages = signal<ImageAsset[]>(props.images);
  const index = signal(props.initialIndex ?? 0);
  const useOriginal = signal(false);
  const zoomScale = signal(1);
  const liveZoom = signal(1);
  const menu = signal(false);
  const currentResolved = signal<ResolvedImage | null>(null);
  const notice = signal<string | null>(null);

  void applyOfflineIllustrationOverrides(props.item.id, props.images)
    .then((next) => resolvedImages.set(next))
    .catch(() => undefined);

  const currentAsset = computed(() => resolvedImages()[index()]);
  const activeUrl = computed(() => {
    const asset = currentAsset();
    if (!asset) return "";
    return useOriginal() && asset.originalUrl ? asset.originalUrl : asset.url;
  });
  const isZoomed = () => liveZoom() > 1.05;
  const saved = () => isMediaInLibrary(props.item.id);
  const controlSize = platform.desktop ? "md" : "lg";
  const hasTitleBar = () => platform.desktop && titleBar().height > 0;

  function toggleMenu() {
    menu.update((v) => !v);
  }

  function resetZoom() {
    zoomScale.set(1);
    liveZoom.set(1);
  }

  function goTo(nextIdx: number) {
    if (isZoomed() || nextIdx < 0 || nextIdx >= resolvedImages().length) return;
    index.set(nextIdx);
    resetZoom();
    notice.set(null);
    void recordReadHistory({
      item: props.item,
      position: { kind: "illustration", index: nextIdx },
    }).catch(() => undefined);
  }

  effect(() => {
    if (!notice()) return;
    const timer = setTimeout(() => notice.set(null), 2800);
    return () => clearTimeout(timer);
  });

  effect(() =>
    keymap.bind({
      m: toggleMenu,
      space: () => goTo(index() + 1),
      "0": resetZoom,
      escape: () => (menu() ? menu.set(false) : props.onClose()),
      left: () => goTo(index() - 1),
      right: () => goTo(index() + 1),
      pageup: () => goTo(index() - 1),
      pagedown: () => goTo(index() + 1),
    }),
  );

  async function handleSaveOriginal() {
    const resolved = currentResolved();
    if (!resolved) return;
    notice.set(null);
    try {
      const ext = resolved.mimeType.split("/")[1] || "png";
      const outcome = await saveCachedImage(
        resolved.localPath,
        `${props.item.externalId}-${index() + 1}.${ext}`,
      );
      if (outcome.status === "saved") {
        notice.set(t("spike.cache.savedMessage", { path: outcome.savedPath }));
      } else if (outcome.status === "unsupported") {
        notice.set(t("spike.cache.saveUnsupported"));
      }
    } catch (err) {
      notice.set(err instanceof Error ? err.message : String(err));
    }
  }

  void recordReadHistory({
    item: props.item,
    position: { kind: "illustration", index: index() },
  }).catch(() => undefined);

  return (
    <View class="flex-1 w-full bg-background">
      <Scroll
        testID="illustration-zoom-scroll"
        accessibilityLabel={t("reader.manga.menu")}
        class="flex-1 w-full bg-background"
        minimumZoomScale={1}
        maximumZoomScale={4}
        zoomScale={zoomScale()}
        bouncesZoom
        centerContent
        onPress={toggleMenu}
        onScroll={({ zoomScale: reported }) => liveZoom.set(reported)}
      >
        <View
          class="w-full items-center justify-center p-4"
          style={{ minHeight: Math.max(320, windowSize().height) }}
        >
          <View
            class="w-full max-w-5xl rounded-md overflow-hidden"
            style={{ height: Math.max(280, windowSize().height - 32) }}
          >
            <CachedImage
              url={activeUrl()}
              referer={currentAsset()?.referer ?? props.item.coverReferer}
              class="w-full h-full"
              objectFit="contain"
              onResolved={(info) => currentResolved.set(info)}
            />
          </View>
        </View>
      </Scroll>

      {menu() ? (
        <View class="absolute inset-0" style={{ pointerEvents: "box-none" }}>
          <Surface variant="flat" class="absolute inset-x-0 top-0 border-b border-border">
            {hasTitleBar() ? (
              <View desktop={{ windowDrag: true }} style={{ height: titleBar().height }} class="w-full" />
            ) : null}
            <View
              desktop={{ windowDrag: true }}
              class="flex-row flex-wrap items-center justify-between gap-2 px-3 py-2"
            >
              <View class="flex-row items-center gap-2 flex-1 min-w-0">
                <Button
                  testID="illustration-viewer-back"
                  variant="ghost"
                  size={controlSize}
                  leadingIcon="chevron-left"
                  onPress={props.onClose}
                >
                  {t("common.back")}
                </Button>
                <View class="flex-1 min-w-0">
                  <Text class="text-sm font-semibold text-foreground line-clamp-1">
                    {props.item.title}
                  </Text>
                  <Text testID="illustration-counter" class="text-xs text-muted-foreground tabular-nums">
                    {`${index() + 1} / ${Math.max(1, resolvedImages().length)}`}
                  </Text>
                </View>
              </View>

              <IconButton
                icon="x"
                size={controlSize}
                testID="illustration-menu-hide"
                accessibilityLabel={t("reader.manga.hide")}
                tooltip={<Tooltip text={t("reader.manga.hide")} />}
                onPress={() => menu.set(false)}
              />
            </View>
          </Surface>

          <Surface variant="flat" class="absolute inset-x-0 bottom-0 items-center gap-2 px-3 py-2 border-t border-border">
            <View class="w-full max-w-2xl flex-row items-center justify-between gap-2">
              <Button
                testID="illustration-prev"
                variant="ghost"
                size={controlSize}
                leadingIcon="chevron-left"
                disabled={isZoomed() || index() <= 0}
                onPress={() => goTo(index() - 1)}
              >
                {t("reader.prevPage")}
              </Button>

              <ToggleGroup accessibilityLabel={t("reader.manga.resetZoom")}>
                <Toggle
                  label="1×"
                  pressed={zoomScale() === 1}
                  onChange={() => {
                    zoomScale.set(1);
                    liveZoom.set(1);
                  }}
                />
                <Toggle
                  label="2×"
                  pressed={zoomScale() === 2}
                  onChange={() => {
                    zoomScale.set(2);
                    liveZoom.set(2);
                  }}
                />
              </ToggleGroup>

              <Button
                testID="illustration-next"
                variant="ghost"
                size={controlSize}
                trailingIcon="chevron-right"
                disabled={isZoomed() || index() >= resolvedImages().length - 1}
                onPress={() => goTo(index() + 1)}
              >
                {t("reader.nextPage")}
              </Button>
            </View>

            <View class="w-full max-w-2xl flex-row flex-wrap items-center justify-center gap-2">
              {currentAsset()?.originalUrl ? (
                <Button
                  testID="illustration-toggle-original"
                  variant={useOriginal() ? "secondary" : "ghost"}
                  size={controlSize}
                  leadingIcon="image"
                  onPress={() => useOriginal.update((v) => !v)}
                >
                  {useOriginal() ? t("reader.illustration.originalActive") : t("reader.illustration.switchOriginal")}
                </Button>
              ) : null}
              <Button
                testID="illustration-save-btn"
                variant="ghost"
                size={controlSize}
                leadingIcon="download"
                disabled={!currentResolved()}
                onPress={() => void handleSaveOriginal()}
              >
                {t("reader.illustration.saveOriginal")}
              </Button>
              <Button
                testID="illustration-library-btn"
                variant={saved() ? "secondary" : "ghost"}
                size={controlSize}
                leadingIcon="bookmark"
                onPress={() => void toggleLibraryItem(props.item)}
              >
                {saved() ? t("detail.inLibrary") : t("detail.addToLibrary")}
              </Button>
            </View>

            {props.item.authors.length > 0 || props.item.tags.length > 0 ? (
              <View class="w-full max-w-2xl flex-row flex-wrap items-center justify-center gap-1.5">
                {props.item.authors.map((author) => (
                  <Button
                    variant="secondary"
                    size="sm"
                    onPress={() => props.onSelectAuthor?.(author)}
                  >
                    {author.name}
                  </Button>
                ))}
                {props.item.tags.slice(0, 6).map((tag) => (
                  <Button
                    variant="ghost"
                    size="sm"
                    onPress={() => props.onSelectTag?.(tag)}
                  >
                    {`#${tag.name}`}
                  </Button>
                ))}
              </View>
            ) : null}
          </Surface>
        </View>
      ) : null}

      {notice() ? (
        <View class="absolute inset-x-0 bottom-10 items-center" style={{ pointerEvents: "none" }}>
          <Toast title={notice()!} onDismissRequest={() => notice.set(null)} />
        </View>
      ) : null}
    </View>
  );
}
