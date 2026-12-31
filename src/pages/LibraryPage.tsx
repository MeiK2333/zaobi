import { computed, Scroll, signal, View } from "nsh";
import { t } from "../core/i18n";
import { libraryEntries, toggleLibraryItem } from "../core/store";
import type { MediaItem } from "../core/types";
import { Badge, Button, Dialog, Empty, ListItem, Separator, Surface } from "../ui";
import { allWorks, CollectionFilters, filterCollection } from "../components/CollectionFilters";

export interface LibraryPageProps {
  onGoDiscover: () => void;
  onSelectMedia?: (item: MediaItem) => void;
}

export function LibraryPage(props: LibraryPageProps) {
  const filter = signal(allWorks);
  const filtered = computed(() => filterCollection(libraryEntries(), filter()));
  const filtering = () => filter().siteId !== "all" || filter().kind !== "all";
  const pendingRemove = signal<MediaItem | null>(null);
  const removing = signal(false);

  async function confirmRemove() {
    const target = pendingRemove();
    if (!target || removing()) return;
    removing.set(true);
    try {
      await toggleLibraryItem(target);
      pendingRemove.set(null);
    } finally {
      removing.set(false);
    }
  }

  return (
    <Scroll class="flex-1 w-full bg-background">
      <View class="w-full max-w-5xl self-center px-5 py-5 gap-4">
        <CollectionFilters value={filter()} onChange={(next) => filter.set(next)} testIDPrefix="library-filter" />

        {filtered().length === 0 ? (
          <Empty
            icon="bookmark"
            title={filtering() ? t("site.noMatches") : t("library.emptyTitle")}
            description={filtering() ? undefined : t("library.emptyDescription")}
            action={filtering() ? (
              <Button variant="outline" onPress={() => filter.set(allWorks)}>{t("site.reset")}</Button>
            ) : (
              <Button testID="library-go-discover" variant="outline" onPress={props.onGoDiscover}>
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
                    testID={`library-item-${item.id}`}
                    leadingIcon={item.kind === "illustration" ? "image" : "book-open"}
                    title={item.title}
                    subtitle={item.authors.map((a) => a.name).join(" / ") || item.sourceId}
                    trailing={
                      <View class="flex-row items-center gap-2">
                        <Badge label={t(`media.${item.kind}`)} tone="neutral" />
                        <Button
                          testID={`library-remove-${item.id}`}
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
        open={pendingRemove() !== null}
        onOpenChange={({ open }) => {
          if (!open && !removing()) pendingRemove.set(null);
        }}
        title={t("library.removeDialogTitle")}
        description={
          pendingRemove()
            ? t("library.removeDialogDescription", { title: pendingRemove()!.title })
            : undefined
        }
        footer={
          <>
            <Button
              testID="library-remove-cancel"
              variant="outline"
              disabled={removing()}
              onPress={() => pendingRemove.set(null)}
            >
              {t("common.cancel")}
            </Button>
            <Button
              testID="library-remove-confirm"
              variant="destructive"
              loading={removing()}
              onPress={() => void confirmRemove()}
            >
              {t("library.removeConfirm")}
            </Button>
          </>
        }
      />
    </Scroll>
  );
}
