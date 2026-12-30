import { computed, Scroll, signal, Text, View } from "nsh";
import { t } from "../core/i18n";
import { clearReadHistory, historyEntries, removeHistoryEntry } from "../core/store";
import type { MediaItem, MediaKindFilter, ReadHistoryEntry } from "../core/types";
import { Badge, Button, Empty, ListItem, Separator, Surface } from "../ui";
import { MediaKindFilterBar } from "./DiscoverPage";

export interface HistoryPageProps {
  onGoDiscover: () => void;
  onSelectMedia?: (item: MediaItem) => void;
}

function formatProgress(entry: ReadHistoryEntry): string {
  const pos = entry.position;
  if (pos.kind === "manga" && pos.total > 0) {
    return `${entry.chapterTitle ? `${entry.chapterTitle} · ` : ""}${pos.page + 1}/${pos.total}`;
  }
  if (pos.kind === "illustration") {
    return `#${pos.index + 1}`;
  }
  return entry.chapterTitle ?? "";
}

export function HistoryPage(props: HistoryPageProps) {
  const kind = signal<MediaKindFilter>("all");
  const filtered = computed(() => {
    const active = kind();
    return historyEntries().filter((entry) => {
      if (active === "all") return true;
      return entry.item?.kind === active;
    });
  });

  return (
    <Scroll class="flex-1 w-full bg-background">
      <View class="w-full max-w-5xl self-center px-5 py-5 gap-4">
        <View class="flex-row flex-wrap items-center justify-between gap-3">
          <View class="flex-row items-center gap-3">
            <Text class="text-2xl font-semibold text-foreground">{t("history.title")}</Text>
            {historyEntries().length > 0 ? (
              <Button
                testID="history-clear-all"
                variant="ghost"
                size="sm"
                leadingIcon="trash"
                onPress={() => void clearReadHistory()}
              >
                {t("gallery.overlay.clearCache")}
              </Button>
            ) : null}
          </View>
          <MediaKindFilterBar value={kind()} onChange={(next) => kind.set(next)} testIDPrefix="history-filter" />
        </View>

        {filtered().length === 0 ? (
          <Empty
            icon="clock"
            title={t("history.emptyTitle")}
            description={t("history.emptyDescription")}
            action={
              <Button testID="history-go-discover" variant="outline" onPress={props.onGoDiscover}>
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
                    testID={`history-item-${item.id}`}
                    leadingIcon="clock"
                    title={item.title}
                    subtitle={formatProgress(entry) || item.sourceId}
                    trailing={
                      <View class="flex-row items-center gap-2">
                        <Badge label={t(`media.${item.kind}`)} tone="neutral" />
                        <Button
                          testID={`history-remove-${item.id}`}
                          variant="ghost"
                          size="sm"
                          onPress={() => void removeHistoryEntry(entry.mediaId)}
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
