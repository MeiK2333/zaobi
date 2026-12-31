import { Image, resource, Text, View } from "nsh";
import { ImageCache, type ResolvedImage } from "../core/bridge";
import { rewritePixivImageUrl } from "../sources/pixivImage";
import { Icon, Skeleton } from "../ui";

export interface CachedImageProps {
  url: string;
  referer?: string;
  class?: string;
  objectFit?: "cover" | "contain";
  testID?: string;
  onResolved?: (resolved: ResolvedImage) => void;
}

export function CachedImage(props: CachedImageProps) {
  const imageResource = resource(
    () => ({ url: rewritePixivImageUrl(props.url), referer: props.referer }),
    async ({ url, referer }) => {
      if (!url) {
        throw new Error("empty image URL");
      }
      if (url.startsWith("file://") || url.startsWith("asset:/") || url.startsWith("data:")) {
        const direct: ResolvedImage = {
          localPath: url,
          fileUrl: url,
          width: 0,
          height: 0,
          byteSize: 0,
          mimeType: "image/*",
          cached: true,
        };
        props.onResolved?.(direct);
        return direct;
      }
      const info = await ImageCache.resolve({
        url,
        referer,
        timeoutMs: 15_000,
      });
      props.onResolved?.(info);
      return info;
    },
  );

  return (
    <View testID={props.testID} class={`overflow-hidden bg-muted ${props.class ?? ""}`}>
      {imageResource() ? (
        <Image
          src={imageResource()!.fileUrl}
          fadeDuration={0}
          class="w-full h-full"
          style={{ objectFit: props.objectFit ?? "cover" }}
        />
      ) : imageResource.error() ? (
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
