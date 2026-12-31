import { List, Text, View, windowSize } from "nsh";
import { ImageCache } from "../core/bridge";
import { t } from "../core/i18n";
import type { MediaItem } from "../core/types";
import { rewritePixivImageUrl } from "../sources/pixivImage";
import { Badge, Button, Surface } from "../ui";
import { CachedImage } from "./CachedImage";

export interface MediaCardProps {
  item: MediaItem;
  testID?: string;
  onPress: (item: MediaItem) => void;
}

export function MediaCard(props: MediaCardProps) {
  const subtitle = () =>
    props.item.authors.map((a) => a.name).join(" / ") || props.item.sourceId;

  return (
    <Surface variant="card" class="flex-1 p-2.5 gap-2 justify-between">
      <View class="gap-2">
        <CachedImage
          url={props.item.coverUrl}
          referer={props.item.coverReferer}
          class="w-full h-44 rounded-md"
          objectFit="cover"
        />
        <View class="gap-1">
          <Badge label={t(`media.${props.item.kind}`)} tone="neutral" />
          <Text class="text-sm font-medium text-foreground line-clamp-2">
            {props.item.title}
          </Text>
          <Text class="text-xs text-muted-foreground line-clamp-1">
            {subtitle()}
          </Text>
        </View>
      </View>
      <Button
        testID={props.testID ?? `media-card-${props.item.id}`}
        variant="outline"
        size="sm"
        onPress={() => props.onPress(props.item)}
      >
        {t("detail.openWork")}
      </Button>
    </Surface>
  );
}

export interface MediaGridProps {
  items: readonly MediaItem[];
  onSelect: (item: MediaItem) => void;
}

export function MediaGrid(props: MediaGridProps) {
  const columns = () => {
    const winW = windowSize().width;
    const isWide = winW >= 768;
    const contentW = isWide ? Math.min(winW - 224, 1024) - 40 : winW - 24;
    if (contentW < 520) return 2;
    if (contentW < 740) return 3;
    if (contentW < 920) return 4;
    return 5;
  };

  const rows = () => {
    const cols = columns();
    const list = props.items;
    const result: Array<Array<MediaItem | null>> = [];
    for (let i = 0; i < list.length; i += cols) {
      const row: Array<MediaItem | null> = list.slice(i, i + cols);
      while (row.length < cols) row.push(null);
      result.push(row);
    }
    return result;
  };

  return (
    <List
      testID="media-grid"
      viewport="parent"
      class="w-full"
      each={rows()}
      estimatedItemSize={300}
      keyExtractor={(row, idx) =>
        row.map((item) => item?.id ?? "_").join("|") || `row-${idx}`
      }
      onPrefetch={({ first, last }) => {
        const prefetchItems = rows()
          .slice(first, last + 1)
          .flat()
          .filter((item): item is MediaItem => item !== null && Boolean(item.coverUrl))
          .map((item) => ({
            url: rewritePixivImageUrl(item.coverUrl),
            referer: item.coverReferer,
          }));
        if (prefetchItems.length > 0) {
          void ImageCache.prefetch(prefetchItems).catch(() => undefined);
        }
      }}
    >
      {(row) => (
        <View class="w-full flex-row gap-3 pb-3">
          {row().map((item) =>
            item ? (
              <View testID={`media-cell-${item.id}`} class="flex-1 min-w-0">
                <MediaCard item={item} onPress={props.onSelect} />
              </View>
            ) : (
              <View class="flex-1 min-w-0" />
            ),
          )}
        </View>
      )}
    </List>
  );
}
