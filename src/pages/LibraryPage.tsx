import { computed, Scroll, signal, View } from "nsh";
import { CachedImage } from "../components/CachedImage";
import { allWorks, CollectionFilters, filterCollection } from "../components/CollectionFilters";
import { activeDownloadCount, downloadedMediaIdSet } from "../core/downloads";
import { t } from "../core/i18n";
import { libraryEntries, toggleLibraryItem } from "../core/store";
import type { MediaItem } from "../core/types";
import {
  Badge,
  Button,
  Dialog,
  Empty,
  IconButton,
  ListItem,
  PageContainer,
  PageHeading,
  Separator,
  Surface,
  Toggle,
} from "../ui";

export interface LibraryPageProps {
  onGoDiscover: () => void;
  onSelectMedia?: (item: MediaItem) => void;
  onOpenDownloads?: () => void;
}

export function LibraryPage(props: LibraryPageProps) {
  const filter = signal(allWorks);
  const onlyDownloaded = signal(false);
  const downloadedIds = computed(() => downloadedMediaIdSet());
  const activeCount = computed(() => activeDownloadCount());
  const filtered = computed(() => {
    const base = filterCollection(libraryEntries(), filter());
    if (!onlyDownloaded()) return base;
    const set = downloadedIds();
    return base.filter((entry) => set.has(entry.mediaId));
  });
  const filtering = () =>
    filter().siteId !== "all" || filter().kind !== "all" || onlyDownloaded();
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
    <View class="flex-1 w-full bg-background">
      <PageHeading
        title={t("library.title")}
        end={
          props.onOpenDownloads ? (
            <Button
              testID="library-open-downloads"
              variant="outline"
              size="sm"
              leadingIcon="download"
              onPress={props.onOpenDownloads}
            >
              {activeCount() > 0
                ? t("library.downloadsActive", { count: activeCount() })
                : t("library.downloadsButton")}
            </Button>
          ) : undefined
        }
      />
      <Scroll class="flex-1 w-full">
        <PageContainer>
          <View class="flex-row flex-wrap items-center gap-3">
            <CollectionFilters value={filter()} onChange={(next) => filter.set(next)} testIDPrefix="library-filter" />
            <Toggle
              testID="library-filter-downloaded"
              label={t("library.onlyDownloaded")}
              pressed={onlyDownloaded()}
              onChange={({ pressed }) => onlyDownloaded.set(pressed)}
            />
          </View>

          {filtered().length === 0 ? (
            <Empty
              icon="bookmark"
              title={filtering() ? t("site.noMatches") : t("library.emptyTitle")}
              description={filtering() ? undefined : t("library.emptyDescription")}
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
                      leading={
                        <CachedImage
                          url={item.coverUrl}
                          referer={item.coverReferer}
                          class="w-11 h-16 rounded-md shrink-0"
                          objectFit="cover"
                        />
                      }
                      title={item.title}
                      subtitle={item.authors.map((a) => a.name).join(" / ") || item.sourceId}
                      trailing={
                        <View class="flex-row items-center gap-1.5">
                          {downloadedIds().has(item.id) ? (
                            <Badge label={t("detail.downloaded")} tone="success" />
                          ) : null}
                          <Badge label={t(`media.${item.kind}`)} tone="neutral" />
                        </View>
                      }
                      endAction={
                        <IconButton
                          testID={`library-remove-${item.id}`}
                          icon="trash"
                          variant="ghost"
                          size="sm"
                          accessibilityLabel={t("gallery.button.delete")}
                          onPress={() => pendingRemove.set(item)}
                        />
                      }
                      onPress={() => props.onSelectMedia?.(item)}
                    />
                  </View>
                );
              })}
            </Surface>
          )}
        </PageContainer>
      </Scroll>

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
    </View>
  );
}
