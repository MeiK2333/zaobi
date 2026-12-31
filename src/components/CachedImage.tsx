import { effect, Image, resource, signal, Text, untracked, View } from "nsh";
import {
  clearResolvedImageCache,
  deleteCachedResolvedImage,
  getCachedResolvedImage,
  ImageCache,
  setCachedResolvedImage,
  type ResolvedImage,
} from "../core/bridge";
import { rewritePixivImageUrl } from "../sources/pixivImage";
import { Icon, Skeleton } from "../ui";

export { clearResolvedImageCache };

export interface CachedImageProps {
  url: string;
  referer?: string;
  /** When false, defers network resolution and keeps the placeholder skeleton. Defaults to true. */
  enabled?: boolean;
  class?: string;
  objectFit?: "cover" | "contain";
  testID?: string;
  accessibilityLabel?: string;
  onResolved?: (resolved: ResolvedImage) => void;
  /** Called after decode, including pixel dimensions for local images. */
  onLoad?: (resolved: ResolvedImage) => void;
  /** The caller owns loading, error and retry UI instead of automatic decode retry. */
  onFailure?: () => void;
}

interface ResolvedEntry {
  requestUrl: string;
  info: ResolvedImage;
}

function isDirectImageUrl(url: string): boolean {
  return url.startsWith("file://") || url.startsWith("asset:/") || url.startsWith("data:");
}

function directResolved(url: string): ResolvedImage {
  return {
    localPath: url,
    fileUrl: url,
    width: 0,
    height: 0,
    byteSize: 0,
    mimeType: "image/*",
    cached: true,
  };
}

export function CachedImage(props: CachedImageProps) {
  const retryCount = signal(0);
  const retriedUrls = new Set<string>();
  let lastNotifiedFileUrl: string | null = null;

  const targetUrl = () => rewritePixivImageUrl(props.url);
  const isEnabled = () => props.enabled !== false;

  const syncHit = (): ResolvedImage | undefined => {
    if (!isEnabled()) return undefined;
    const url = targetUrl();
    if (!url) return undefined;
    if (isDirectImageUrl(url)) {
      return directResolved(url);
    }
    return getCachedResolvedImage(url);
  };

  const imageResource = resource(
    () => {
      if (!isEnabled()) return null;
      const url = targetUrl();
      if (!url) return { url: "", referer: props.referer, retry: retryCount() };
      if (isDirectImageUrl(url) || getCachedResolvedImage(url)) return null;
      return { url, referer: props.referer, retry: retryCount() };
    },
    async ({ url, referer }): Promise<ResolvedEntry> => {
      if (!url) {
        throw new Error("empty image URL");
      }
      const info = await ImageCache.resolve({
        url,
        referer,
        timeoutMs: 15_000,
      });
      setCachedResolvedImage(url, info);
      return { requestUrl: url, info };
    },
  );

  const activeImage = (): ResolvedImage | undefined => {
    const directOrCached = syncHit();
    if (directOrCached) return directOrCached;
    const resolved = imageResource();
    if (resolved && resolved.requestUrl === targetUrl()) {
      return resolved.info;
    }
    return undefined;
  };

  effect(() => {
    const info = activeImage();
    if (!info && isEnabled() && imageResource.error() && props.onFailure) {
      untracked(props.onFailure);
    }
    if (info && info.fileUrl !== lastNotifiedFileUrl) {
      lastNotifiedFileUrl = info.fileUrl;
      if (props.onResolved) {
        const notify = props.onResolved;
        queueMicrotask(() => notify(info));
      }
    }
  });

  const handleImageError = () => {
    const url = targetUrl();
    if (props.onFailure) {
      deleteCachedResolvedImage(url);
      props.onFailure();
      return;
    }
    if (!url || isDirectImageUrl(url)) return;
    if (deleteCachedResolvedImage(url) && !retriedUrls.has(url)) {
      retriedUrls.add(url);
      lastNotifiedFileUrl = null;
      retryCount.set(retryCount() + 1);
    }
  };

  return (
    <View testID={props.testID} class={`overflow-hidden bg-muted ${props.class ?? ""}`}>
      {activeImage() ? (
        <Image
          src={activeImage()!.fileUrl}
          accessibilityLabel={props.accessibilityLabel}
          fadeDuration={0}
          class="w-full h-full"
          style={{ objectFit: props.objectFit ?? "cover" }}
          onError={handleImageError}
          onLoad={({ size }) => {
            const info = activeImage();
            if (info && props.onLoad) props.onLoad({ ...info, ...size });
          }}
        />
      ) : props.onFailure ? null : isEnabled() && imageResource.error() ? (
        <View class="flex-1 w-full h-full items-center justify-center gap-1 p-2">
          <Icon name="image" size="md" tone="muted" />
          <Text class="text-xs text-muted-foreground">—</Text>
        </View>
      ) : (
        <Skeleton class="w-full h-full rounded-none" />
      )}
    </View>
  );
}
