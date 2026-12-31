import { computed, Scroll, signal, View } from "nsh";
import { downloadedMediaIdSet } from "../core/downloads";
import { t } from "../core/i18n";
import { clearReadHistory, historyEntries, removeHistoryEntry } from "../core/store";
import type { MediaItem, ReadHistoryEntry } from "../core/types";
import { Badge, Button, Dialog, Empty, ListItem, Separator, Surface, Toggle } from "../ui";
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
  const onlyDownloaded = signal(false);
  const downloadedIds = computed(() => downloadedMediaIdSet());
  const filtered = computed(() => {
    const base = filterCollection(historyEntries(), filter());
    if (!onlyDownloaded()) return base;
    const set = downloadedIds();
    return base.filter((entry) => set.has(entry.mediaId));
  });
  const filtering = () =>
    filter().siteId !== "all" || filter().kind !== "all" || onlyDownloaded();
  const clearDialogOpen = signal(false);
  const clearingAll = signal(false);
  const pendingRemove = signal<MediaItem | null>(null);
  const removingOne = signal(false);

  async function confirmClearAll() {
    if (clearingAll()) return;
    clearingAll.set(true);
    try {
      await clearReadHistory();
      clearDialogOpen.set(false);
    } finally {
      clearingAll.set(false);
    }
  }

  async function confirmRemoveOne() {
    const target = pendingRemove();
    if (!target || removingOne()) return;
    removingOne.set(true);
    try {
      await removeHistoryEntry(target.id);
      pendingRemove.set(null);
    } finally {
      removingOne.set(false);
    }
  }

  return (
    <Scroll class="flex-1 w-full bg-background">
      <View class="w-full max-w-5xl self-center px-5 py-5 gap-4">
        <View class="flex-row flex-wrap items-center justify-between gap-3">
          <View class="flex-row flex-wrap items-center gap-3">
            <CollectionFilters value={filter()} onChange={(next) => filter.set(next)} testIDPrefix="history-filter" />
            <Toggle
              testID="history-filter-downloaded"
              label={t("library.onlyDownloaded")}
              pressed={onlyDownloaded()}
              onChange={({ pressed }) => onlyDownloaded.set(pressed)}
            />
          </View>
          {!filtering() && historyEntries().length > 0 ? (
            <Button
              testID="history-clear-all"
              variant="destructive"
              size="sm"
              leadingIcon="trash"
              onPress={() => clearDialogOpen.set(true)}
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
              <Button
                variant="outline"
                onPress={() => {
                  filter.set(allWorks);
                  onlyDownloaded.set(false);
                }}
              >
                {t("site.reset")}
              </Button>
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
                        {downloadedIds().has(item.id) ? (
                          <Badge label={t("detail.downloaded")} tone="success" />
                        ) : null}
                        <Badge label={t(`media.${item.kind}`)} tone="neutral" />
                        <Button
                          testID={`history-remove-${item.id}`}
                          variant="destructive"
                          size="sm"
                          onPress={() => pendingRemove.set(item)}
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

      <Dialog
        role="alertdialog"
        open={clearDialogOpen()}
        onOpenChange={({ open }) => {
          if (!clearingAll()) clearDialogOpen.set(open);
        }}
        title={t("history.clearDialogTitle")}
        description={t("history.clearDialogDescription")}
        footer={
          <>
            <Button
              testID="history-clear-cancel"
              variant="outline"
              disabled={clearingAll()}
              onPress={() => clearDialogOpen.set(false)}
            >
              {t("common.cancel")}
            </Button>
            <Button
              testID="history-clear-confirm"
              variant="destructive"
              loading={clearingAll()}
              onPress={() => void confirmClearAll()}
            >
              {t("history.clearConfirm")}
            </Button>
          </>
        }
      />

      <Dialog
        role="alertdialog"
        open={pendingRemove() !== null}
        onOpenChange={({ open }) => {
          if (!open && !removingOne()) pendingRemove.set(null);
        }}
        title={t("history.removeDialogTitle")}
        description={
          pendingRemove()
            ? t("history.removeDialogDescription", { title: pendingRemove()!.title })
            : undefined
        }
        footer={
          <>
            <Button
              testID="history-remove-cancel"
              variant="outline"
              disabled={removingOne()}
              onPress={() => pendingRemove.set(null)}
            >
              {t("common.cancel")}
            </Button>
            <Button
              testID="history-remove-confirm"
              variant="destructive"
              loading={removingOne()}
              onPress={() => void confirmRemoveOne()}
            >
              {t("history.removeConfirm")}
            </Button>
          </>
        }
      />
    </Scroll>
  );
}
