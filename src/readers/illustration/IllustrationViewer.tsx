import { computed, Scroll, signal, Text, View } from "nsh";
import { CachedImage } from "../../components/CachedImage";
import { saveCachedImage, type ResolvedImage } from "../../core/bridge";
import { applyOfflineIllustrationOverrides } from "../../core/downloads";
import { t } from "../../core/i18n";
import { isMediaInLibrary, recordReadHistory, toggleLibraryItem } from "../../core/store";
import type { ImageAsset, MediaItem, NamedRef } from "../../core/types";
import { Button, Separator, Surface } from "../../ui";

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

  function goTo(nextIdx: number) {
    if (nextIdx < 0 || nextIdx >= resolvedImages().length) return;
    index.set(nextIdx);
    zoomScale.set(1);
    liveZoom.set(1);
    notice.set(null);
    void recordReadHistory({
      item: props.item,
      position: { kind: "illustration", index: nextIdx },
    }).catch(() => undefined);
  }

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
      <View class="px-4 py-3 flex-row flex-wrap items-center justify-between gap-2 bg-card border-b border-border">
        <View class="flex-row items-center gap-2 flex-1">
          <Button testID="illustration-viewer-back" variant="outline" size="sm" onPress={props.onClose}>
            {t("common.back")}
          </Button>
          <Text class="text-sm font-semibold text-foreground flex-1 line-clamp-1">
            {props.item.title}
          </Text>
          <Text testID="illustration-counter" class="text-xs text-muted-foreground tabular-nums">
            {`${index() + 1} / ${Math.max(1, resolvedImages().length)}`}
          </Text>
        </View>

        <View class="flex-row flex-wrap items-center gap-2">
          {currentAsset()?.originalUrl ? (
            <Button
              testID="illustration-toggle-original"
              variant={useOriginal() ? "primary" : "outline"}
              size="sm"
              onPress={() => useOriginal.update((v) => !v)}
            >
              {useOriginal() ? t("reader.illustration.originalActive") : t("reader.illustration.switchOriginal")}
            </Button>
          ) : null}
          <Button
            testID="illustration-save-btn"
            variant="outline"
            size="sm"
            leadingIcon="download"
            disabled={!currentResolved()}
            onPress={() => void handleSaveOriginal()}
          >
            {t("reader.illustration.saveOriginal")}
          </Button>
          <Button
            testID="illustration-library-btn"
            variant={saved() ? "secondary" : "primary"}
            size="sm"
            leadingIcon="bookmark"
            onPress={() => void toggleLibraryItem(props.item)}
          >
            {saved() ? t("detail.inLibrary") : t("detail.addToLibrary")}
          </Button>
        </View>
      </View>

      <Scroll
        testID="illustration-zoom-scroll"
        class="flex-1 w-full bg-background"
        minimumZoomScale={1}
        maximumZoomScale={4}
        zoomScale={zoomScale()}
        bouncesZoom
        centerContent
        onScroll={({ zoomScale: reported }) => liveZoom.set(reported)}
      >
        <View class="w-full items-center justify-center p-4">
          <CachedImage
            url={activeUrl()}
            referer={currentAsset()?.referer ?? props.item.coverReferer}
            class="w-full max-w-3xl h-[560px] rounded-md"
            objectFit="contain"
            onResolved={(info) => currentResolved.set(info)}
          />
        </View>
      </Scroll>

      {notice() ? (
        <Surface variant="muted" class="mx-4 mb-2 py-2 px-3">
          <Text class="text-xs text-foreground">{notice()}</Text>
        </Surface>
      ) : null}

      <Separator />

      <View class="px-4 py-2.5 gap-2 bg-card">
        <View class="flex-row items-center justify-between gap-2">
          <Button
            testID="illustration-prev"
            variant="outline"
            size="sm"
            disabled={isZoomed() || index() <= 0}
            onPress={() => goTo(index() - 1)}
          >
            {t("reader.prevPage")}
          </Button>

          <View class="flex-row items-center gap-1.5">
            <Button
              variant={zoomScale() === 1 ? "primary" : "ghost"}
              size="sm"
              onPress={() => {
                zoomScale.set(1);
                liveZoom.set(1);
              }}
            >
              1×
            </Button>
            <Button
              variant={zoomScale() === 2 ? "primary" : "ghost"}
              size="sm"
              onPress={() => {
                zoomScale.set(2);
                liveZoom.set(2);
              }}
            >
              2×
            </Button>
          </View>

          <Button
            testID="illustration-next"
            variant="outline"
            size="sm"
            disabled={isZoomed() || index() >= resolvedImages().length - 1}
            onPress={() => goTo(index() + 1)}
          >
            {t("reader.nextPage")}
          </Button>
        </View>

        {props.item.authors.length > 0 || props.item.tags.length > 0 ? (
          <View class="flex-row flex-wrap items-center gap-1.5">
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
      </View>
    </View>
  );
}
