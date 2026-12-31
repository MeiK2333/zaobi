import { cleanup, computed, effect, type ImageAsset, keymap, platform, Scroll, signal, View, windowSize } from "nsh";
import { BackHandler } from "nsh/mobile";
import ao3Icon from "../../assets/sites/ao3.svg";
import asianfanficsIcon from "../../assets/sites/asianfanfics.png";
import banshanrenIcon from "../../assets/sites/banshanren.png";
import biquge365Icon from "../../assets/sites/biquge365.png";
import d8zwIcon from "../../assets/sites/d8zw.png";
import dingdianXiaoshuoIcon from "../../assets/sites/dingdian_xiaoshuo.png";
import dushu96Icon from "../../assets/sites/dushu96.png";
import ehentaiIcon from "../../assets/sites/ehentai.png";
import jmIcon from "../../assets/sites/jm.png";
import manhuabikaIcon from "../../assets/sites/manhuabika.png";
import mangacopyIcon from "../../assets/sites/mangacopy.png";
import manhuaguiIcon from "../../assets/sites/manhuagui.svg";
import nhentaiIcon from "../../assets/sites/nhentai.svg";
import pixivIcon from "../../assets/sites/pixiv.png";
import royalroadIcon from "../../assets/sites/royalroad.png";
import wuxiaworldIcon from "../../assets/sites/wuxiaworld.png";
import xbiqugeInfoIcon from "../../assets/sites/xbiquge_info.png";
import { t } from "../core/i18n";
import {
  homeSitePreferences,
  resetHomeSitePreferences,
  saveHomeSitePreferences,
} from "../core/store";
import type { HomeSitePreferences } from "../core/types";
import {
  isDefaultHomeSitePreferences,
  listSites,
  moveHomeSiteByOffset,
  moveHomeSiteRelative,
  resolveHomeSites,
  setHomeSiteVisible,
  type Site,
} from "../sites/registry";
import { getSource } from "../sources/registry";
import {
  Button,
  IconButton,
  ListItem,
  PageContainer,
  PageHeading,
  SortableListItem,
  Switch,
  Toast,
  type SortableDropEvent,
} from "../ui";

const siteIcons: Record<string, ImageAsset> = {
  mangacopy: mangacopyIcon,
  manhuagui: manhuaguiIcon,
  jm: jmIcon,
  manhuabika: manhuabikaIcon,
  nhentai: nhentaiIcon,
  ehentai: ehentaiIcon,
  pixiv: pixivIcon,
  banshanren: banshanrenIcon,
  dushu96: dushu96Icon,
  dingdian_xiaoshuo: dingdianXiaoshuoIcon,
  asianfanfics: asianfanficsIcon,
  ao3: ao3Icon,
  wuxiaworld: wuxiaworldIcon,
  royalroad: royalroadIcon,
  // These three sites publish only a wordmark or a shared CMS favicon; their
  // tiles use the brand colour and first character of the site wordmark.
  biquge365: biquge365Icon,
  d8zw: d8zwIcon,
  xbiquge_info: xbiqugeInfoIcon,
};

const UNDO_TOAST_MS = 6000;

function siteSubtitle(site: Site): string {
  return site.sourceIds
    .flatMap((id) => getSource(id)?.kinds ?? [])
    .map((kind) => t(`media.${kind}`))
    .join(" · ");
}

/** The directory is local: opening Home never queries a content site. */
export function HomePage(props: { onOpen: (site: Site) => void }) {
  const editing = signal(false);
  const undoSnapshot = signal<HomeSitePreferences | null>(null);

  const columns = computed(() => {
    const width = windowSize().width;
    if (!platform.desktop || width < 600) return 1;
    return width >= 1080 ? 3 : 2;
  });
  const allSites = computed(listSites);
  const resolvedSites = computed(() => resolveHomeSites(allSites(), homeSitePreferences()));
  const visibleSites = computed(() => resolvedSites().filter((entry) => !entry.hidden));
  const visibleCount = computed(() => visibleSites().length);
  const isDefault = computed(() => isDefaultHomeSitePreferences(allSites(), homeSitePreferences()));

  const gridClass = computed(() => {
    switch (columns()) {
      case 1: return "grid grid-cols-1 gap-3";
      case 2: return "grid grid-cols-2 gap-3";
      default: return "grid grid-cols-3 gap-3";
    }
  });

  function exitEditing() {
    editing.set(false);
  }

  effect(() => {
    if (!editing()) return;
    const unbindKey = keymap.bind({
      escape: () => exitEditing(),
    });
    const unbindBack =
      platform.os === "android"
        ? BackHandler.on("press", () => {
            exitEditing();
            return true;
          })
        : undefined;
    cleanup(() => {
      unbindKey();
      unbindBack?.();
    });
  });

  effect(() => {
    if (!undoSnapshot()) return;
    const timer = setTimeout(() => undoSnapshot.set(null), UNDO_TOAST_MS);
    cleanup(() => clearTimeout(timer));
  });

  function handleMoveOffset(siteId: string, delta: -1 | 1) {
    const next = moveHomeSiteByOffset(allSites(), homeSitePreferences(), siteId, delta);
    if (!next) return;
    undoSnapshot.set(null);
    void saveHomeSitePreferences(next).catch(() => undefined);
  }

  function handleDrop(event: SortableDropEvent) {
    const next = moveHomeSiteRelative(
      allSites(),
      homeSitePreferences(),
      event.draggedId,
      event.targetId,
      event.position,
    );
    if (!next) return;
    undoSnapshot.set(null);
    void saveHomeSitePreferences(next).catch(() => undefined);
  }

  function handleToggleVisible(siteId: string, visible: boolean) {
    const next = setHomeSiteVisible(allSites(), homeSitePreferences(), siteId, visible);
    if (!next) return;
    undoSnapshot.set(null);
    void saveHomeSitePreferences(next).catch(() => undefined);
  }

  function handleReset() {
    if (isDefault()) return;
    void resetHomeSitePreferences()
      .then((snapshot) => undoSnapshot.set(snapshot))
      .catch(() => undefined);
  }

  function handleUndoReset() {
    const snapshot = undoSnapshot();
    if (!snapshot) return;
    undoSnapshot.set(null);
    void saveHomeSitePreferences(snapshot).catch(() => undefined);
  }

  return (
    <View class="flex-1 w-full bg-background">
      <PageHeading
        title={t("nav.discover")}
        subtitle={editing() ? t("home.editHint") : undefined}
        end={
          editing() ? (
            <View class="flex-row items-center gap-2">
              <Button
                testID="home-reset-sites"
                variant="outline"
                size={platform.desktop ? "sm" : "md"}
                leadingIcon="rotate-ccw"
                disabled={isDefault()}
                onPress={handleReset}
              >
                {t("home.reset")}
              </Button>
              <Button
                testID="home-done-sites"
                variant="primary"
                size={platform.desktop ? "sm" : "md"}
                onPress={exitEditing}
              >
                {t("common.done")}
              </Button>
            </View>
          ) : (
            <Button
              testID="home-edit-sites"
              variant="ghost"
              size={platform.desktop ? "sm" : "md"}
              leadingIcon="arrow-up-down"
              onPress={() => editing.set(true)}
            >
              {t("home.edit")}
            </Button>
          )
        }
      />
      <Scroll class="flex-1 w-full">
        {editing() ? (
          <PageContainer width="narrow">
            <View testID="home-sort-list" class="gap-1">
              {resolvedSites().map((entry, index) => {
                const { site, hidden } = entry;
                const isFirst = index === 0;
                const isLast = index === resolvedSites().length - 1;
                const lockVisibility = !hidden && visibleCount() <= 1;
                return (
                  <SortableListItem
                    itemId={site.id}
                    dragGroup="home-sites"
                    testID={`site-sort-${site.id}`}
                    title={site.name}
                    subtitle={siteSubtitle(site)}
                    leadingImage={siteIcons[site.id]}
                    leadingIcon={siteIcons[site.id] ? undefined : "book-open"}
                    dimmed={hidden}
                    onDropItem={handleDrop}
                    endAction={
                      <>
                        <IconButton
                          testID={`site-move-up-${site.id}`}
                          icon="arrow-up"
                          variant="ghost"
                          size="sm"
                          disabled={isFirst}
                          accessibilityLabel={t("home.moveUp", { name: site.name })}
                          onPress={() => handleMoveOffset(site.id, -1)}
                        />
                        <IconButton
                          testID={`site-move-down-${site.id}`}
                          icon="arrow-down"
                          variant="ghost"
                          size="sm"
                          disabled={isLast}
                          accessibilityLabel={t("home.moveDown", { name: site.name })}
                          onPress={() => handleMoveOffset(site.id, 1)}
                        />
                        <Switch
                          testID={`site-visible-${site.id}`}
                          checked={!hidden}
                          disabled={lockVisibility}
                          accessibilityLabel={t("home.toggleVisibility", { name: site.name })}
                          onChange={({ checked }) => handleToggleVisible(site.id, checked)}
                        />
                      </>
                    }
                  />
                );
              })}
            </View>
          </PageContainer>
        ) : (
          <PageContainer>
            <View class={gridClass()}>
              {visibleSites().map(({ site }) => (
                <ListItem
                  variant="entry"
                  class="w-full"
                  testID={`site-${site.id}`}
                  title={site.name}
                  subtitle={siteSubtitle(site)}
                  leadingImage={siteIcons[site.id]}
                  leadingIcon={siteIcons[site.id] ? undefined : "book-open"}
                  onPress={() => props.onOpen(site)}
                />
              ))}
            </View>
          </PageContainer>
        )}
      </Scroll>
      {undoSnapshot() ? (
        <View
          class="absolute inset-x-0 bottom-6 items-center px-4"
          style={{ pointerEvents: "box-none" }}
        >
          <Toast
            testID="home-reset-toast"
            title={t("home.resetToast")}
            action={{
              label: t("home.undo"),
              testID: "home-undo-reset",
              onPress: handleUndoReset,
            }}
            onDismissRequest={() => undoSnapshot.set(null)}
          />
        </View>
      ) : null}
    </View>
  );
}
