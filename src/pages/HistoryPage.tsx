import { computed, Scroll, signal, View } from "nsh";
import { t } from "../core/i18n";
import { clearReadHistory, historyEntries, removeHistoryEntry } from "../core/store";
import type { MediaItem, ReadHistoryEntry } from "../core/types";
import { Badge, Button, Empty, ListItem, Separator, Surface } from "../ui";
import { allWorks, CollectionFilters, filterCollection } from "../components/CollectionFilters";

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
  const filter = signal(allWorks);
  const filtered = computed(() => filterCollection(historyEntries(), filter()));
  const filtering = () => filter().siteId !== "all" || filter().kind !== "all";

  return (
    <Scroll class="flex-1 w-full bg-background">
      <View class="w-full max-w-5xl self-center px-5 py-5 gap-4">
        <View class="flex-row flex-wrap items-center justify-between gap-3">
          <CollectionFilters value={filter()} onChange={(next) => filter.set(next)} testIDPrefix="history-filter" />
          {!filtering() && historyEntries().length > 0 ? (
            <Button
              testID="history-clear-all"
              variant="ghost"
              size="sm"
              leadingIcon="trash"
              onPress={() => void clearReadHistory()}
            >
              {t("history.clearAll")}
            </Button>
          ) : null}
        </View>

        {filtered().length === 0 ? (
          <Empty
            icon="clock"
            title={filtering() ? t("site.noMatches") : t("history.emptyTitle")}
            description={filtering() ? undefined : t("history.emptyDescription")}
            action={filtering() ? (
              <Button variant="outline" onPress={() => filter.set(allWorks)}>{t("site.reset")}</Button>
            ) : (
              <Button testID="history-go-discover" variant="outline" onPress={props.onGoDiscover}>
                {t("library.goDiscover")}
              </Button>
            )}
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
