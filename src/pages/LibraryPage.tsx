import { computed, Scroll, signal, Text, View } from "nsh";
import { t } from "../core/i18n";
import { libraryEntries, toggleLibraryItem } from "../core/store";
import type { MediaItem, MediaKindFilter } from "../core/types";
import { Badge, Button, Empty, ListItem, Separator, Surface } from "../ui";
import { MediaKindFilterBar } from "./DiscoverPage";

export interface LibraryPageProps {
  onGoDiscover: () => void;
  onSelectMedia?: (item: MediaItem) => void;
}

export function LibraryPage(props: LibraryPageProps) {
  const kind = signal<MediaKindFilter>("all");
  const filtered = computed(() => {
    const active = kind();
    return libraryEntries().filter((entry) => {
      if (active === "all") return true;
      return entry.item?.kind === active;
    });
  });

  return (
    <Scroll class="flex-1 w-full bg-background">
      <View class="w-full max-w-5xl self-center px-5 py-5 gap-4">
        <View class="flex-row flex-wrap items-center justify-between gap-3">
          <Text class="text-2xl font-semibold text-foreground">{t("library.title")}</Text>
          <MediaKindFilterBar value={kind()} onChange={(next) => kind.set(next)} testIDPrefix="library-filter" />
        </View>

        {filtered().length === 0 ? (
          <Empty
            icon="bookmark"
            title={t("library.emptyTitle")}
            description={t("library.emptyDescription")}
            action={
              <Button testID="library-go-discover" variant="outline" onPress={props.onGoDiscover}>
                {t("library.goDiscover")}
              </Button>
            }
          />
        ) : (
          <Surface variant="card" class="p-2 gap-1">
            {filtered().map((entry, idx) => {
              const item = entry.item;
              if (!item) return null;
              return (
                <View class="gap-1">
                  {idx > 0 ? <Separator /> : null}
                  <ListItem
                    testID={`library-item-${item.id}`}
                    leadingIcon={item.kind === "illustration" ? "image" : "book-open"}
                    title={item.title}
                    subtitle={item.authors.map((a) => a.name).join(" / ") || item.sourceId}
                    trailing={
                      <View class="flex-row items-center gap-2">
                        <Badge label={t(`media.${item.kind}`)} tone="neutral" />
                        <Button
                          testID={`library-remove-${item.id}`}
                          variant="ghost"
                          size="sm"
                          onPress={() => void toggleLibraryItem(item)}
                        >
                          {t("gallery.button.delete")}
                        </Button>
                      </View>
                    }
                    onPress={() => props.onSelectMedia?.(item)}
                  />
                </View>
              );
            })}
          </Surface>
        )}
      </View>
    </Scroll>
  );
}
