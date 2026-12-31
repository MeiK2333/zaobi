import { cleanup, computed, effect, linkedSignal, Text, View } from "nsh";
import { CachedImage } from "../../components/CachedImage";
import type { ResolvedImage } from "../../core/bridge";
import { t } from "../../core/i18n";
import type { ImageAsset, MediaItem } from "../../core/types";
import { Button, Spinner } from "../../ui";

interface MangaImageProps {
  asset: ImageAsset;
  item: MediaItem;
  /** Zero-based position in the chapter. */
  page: number;
  class?: string;
  enabled?: boolean;
  /** Visible slice in image-local points; long strips may be taller than the viewport. */
  visibleTop?: number;
  visibleHeight?: number;
  onResolved?: (info: ResolvedImage) => void;
  onReady?: (asset: ImageAsset) => void;
  onFailed?: (asset: ImageAsset) => void;
}

/** Keep image state scoped to this URL; retry remounts only the failed image. */
export function MangaImage(props: MangaImageProps) {
  // A measured width/height update can replace the asset without changing its URL.
  const source = computed(() => props.enabled === false ? undefined : props.asset.url);
  const state = linkedSignal<"idle" | "pending" | "loading" | "slow" | "failed" | "ready">(
    () => source() === undefined ? "idle" : "pending",
  );
  const waiting = computed(() => state() === "pending" || state() === "loading" || state() === "slow");
  const label = () => ({ page: String(props.page + 1) });

  effect(() => {
    if (!waiting() || source() === undefined) return;
    const show = setTimeout(() => state.set("loading"), 200);
    const slow = setTimeout(() => state.set("slow"), 4000);
    cleanup(() => {
      clearTimeout(show);
      clearTimeout(slow);
    });
  });

  return (
    <View class={`overflow-hidden bg-background ${props.class ?? "w-full h-full"}`}>
      {waiting() || state() === "ready" ? (
        <CachedImage
          url={props.asset.url}
          referer={props.asset.referer ?? props.item.coverReferer}
          accessibilityLabel={t("reader.manga.pageLabel", label())}
          class="w-full h-full bg-background"
          objectFit="contain"
          onResolved={(info) => {
            if (info.width && info.height) props.onResolved?.(info);
          }}
          onLoad={(info) => {
            state.set("ready");
            props.onResolved?.(info);
            props.onReady?.(props.asset);
          }}
          onFailure={() => {
            state.set("failed");
            props.onFailed?.(props.asset);
          }}
        />
      ) : null}
      {state() === "failed" || state() === "loading" || state() === "slow" ? (
        <View
          class="absolute left-0 w-full items-center justify-center gap-2"
          style={{ top: props.visibleTop ?? 0, height: props.visibleHeight ?? "100%" }}
        >
          {state() === "failed" ? (
            <>
              <Text class="text-foreground">{t("reader.manga.pageFailed", label())}</Text>
              <Button size="lg" variant="outline" onPress={() => state.set("pending")}>
                {t("startup.action.retry")}
              </Button>
            </>
          ) : (
            <>
              <Spinner />
              <Text class="text-muted-foreground">
                {state() === "slow" ? t("reader.manga.pageSlow", label()) : t("reader.manga.pageLoading", label())}
              </Text>
            </>
          )}
        </View>
      ) : null}
    </View>
  );
}
