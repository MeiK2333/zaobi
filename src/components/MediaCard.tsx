import { Text, View } from "nsh";
import { t } from "../core/i18n";
import type { MediaItem } from "../core/types";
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
    <Surface variant="card" class="flex-1 p-2.5 gap-2">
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
