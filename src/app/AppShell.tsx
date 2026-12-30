import { effect, platform, signal, Text, View, windowSize } from "nsh";
import { Menu, titleBar } from "nsh/desktop";
import type { EchStatus } from "../core/bridge";
import { t } from "../core/i18n";
import type { AppTab, Chapter, ImageAsset, MediaItem, NamedRef } from "../core/types";
import { AuthorTagPage } from "../pages/AuthorTagPage";
import { DetailPage } from "../pages/DetailPage";
import { DiscoverPage } from "../pages/DiscoverPage";
import { HistoryPage } from "../pages/HistoryPage";
import { LibraryPage } from "../pages/LibraryPage";
import { SettingsPage } from "../pages/SettingsPage";
import { SpikePage } from "../pages/SpikePage";
import { IllustrationViewer } from "../readers/illustration/IllustrationViewer";
import { MangaReader } from "../readers/manga/MangaReader";
import { NovelReader } from "../readers/novel/NovelReader";
import { Badge, Gallery, type IconName, ListItem, Separator, Tab, Tabs } from "../ui";

export interface AppShellProps {
  status: EchStatus;
  onReconnectEch: () => void;
  onSwitchDirect: () => void;
}

type OverlayRoute =
  | { kind: "none" }
  | { kind: "gallery" }
  | { kind: "spike" }
  | { kind: "detail"; item: MediaItem }
  | { kind: "authorTag"; sourceId: string; mode: "author" | "tag"; target: NamedRef }
  | { kind: "mangaReader"; item: MediaItem; chapters: Chapter[]; chapterIndex: number; initialPage?: number }
  | { kind: "novelReader"; item: MediaItem; chapters: Chapter[]; chapterIndex: number }
  | { kind: "illustrationViewer"; item: MediaItem; images: ImageAsset[]; initialIndex: number };

interface NavItemConfig {
  id: AppTab;
  labelKey: string;
  icon: IconName;
  shortcut: string;
}

const NAV_ITEMS: readonly NavItemConfig[] = [
  { id: "discover", labelKey: "nav.discover", icon: "compass", shortcut: "mod+1" },
  { id: "library", labelKey: "nav.library", icon: "bookmark", shortcut: "mod+2" },
  { id: "history", labelKey: "nav.history", icon: "clock", shortcut: "mod+3" },
  { id: "settings", labelKey: "nav.settings", icon: "settings", shortcut: "mod+4" },
];

export function AppShell(props: AppShellProps) {
  const activeTab = signal<AppTab>("discover");
  const routeStack = signal<OverlayRoute[]>([]);

  const currentRoute = (): OverlayRoute => {
    const stack = routeStack();
    return stack.length > 0 ? stack[stack.length - 1] : { kind: "none" };
  };

  function pushRoute(route: OverlayRoute) {
    routeStack.update((stack) => [...stack, route]);
  }

  function popRoute() {
    routeStack.update((stack) => stack.slice(0, -1));
  }

  function selectTab(tab: AppTab) {
    routeStack.set([]);
    activeTab.set(tab);
  }

  // Register desktop application menu wired to the exact same navigation commands.
  effect(() => {
    if (!platform.desktop) return;
    const current = activeTab();
    Menu.setApplicationMenu([
      {
        label: "Zaobi",
        submenu: [
          { role: "about" },
          { type: "separator" },
          { role: "hide" },
          { role: "hideOthers" },
          { role: "showAll" },
          { type: "separator" },
          { role: "quit" },
        ],
      },
      {
        label: t("nav.menu.navigate"),
        submenu: NAV_ITEMS.map((item) => ({
          label: t(item.labelKey),
          shortcut: item.shortcut,
          checked: current === item.id,
          onSelect: () => selectTab(item.id),
        })),
      },
    ]);
  });

  const isWideLayout = () => windowSize().width >= 768;
  const isEch = () => props.status.mode === "ech";
  const modeLabel = () =>
    isEch()
      ? t("network.status.echReady", { count: props.status.cfCidrCount })
      : t("network.status.directMode");

  const openDetail = (item: MediaItem) => pushRoute({ kind: "detail", item });

  const renderContent = () => {
    const route = currentRoute();
    switch (route.kind) {
      case "gallery":
        return <Gallery onClose={popRoute} />;
      case "spike":
        return <SpikePage onClose={popRoute} />;
      case "detail":
        return (
          <DetailPage
            item={route.item}
            onBack={popRoute}
            onOpenMangaReader={(item, chapters, chapterIndex, initialPage) =>
              pushRoute({ kind: "mangaReader", item, chapters, chapterIndex, initialPage })
            }
            onOpenIllustrationViewer={(item, images, initialIndex) =>
              pushRoute({ kind: "illustrationViewer", item, images, initialIndex })
            }
            onOpenNovelReader={(item, chapters, chapterIndex) =>
              pushRoute({ kind: "novelReader", item, chapters, chapterIndex })
            }
            onOpenAuthor={(sourceId, target) =>
              pushRoute({ kind: "authorTag", sourceId, mode: "author", target })
            }
            onOpenTag={(sourceId, target) =>
              pushRoute({ kind: "authorTag", sourceId, mode: "tag", target })
            }
          />
        );
      case "authorTag":
        return (
          <AuthorTagPage
            sourceId={route.sourceId}
            mode={route.mode}
            target={route.target}
            onBack={popRoute}
            onSelectMedia={openDetail}
          />
        );
      case "mangaReader":
        return (
          <MangaReader
            item={route.item}
            chapters={route.chapters}
            initialChapterIndex={route.chapterIndex}
            initialPage={route.initialPage}
            onClose={popRoute}
          />
        );
      case "novelReader":
        return (
          <NovelReader
            item={route.item}
            chapters={route.chapters}
            initialChapterIndex={route.chapterIndex}
            onClose={popRoute}
          />
        );
      case "illustrationViewer":
        return (
          <IllustrationViewer
            item={route.item}
            images={route.images}
            initialIndex={route.initialIndex}
            onClose={popRoute}
            onSelectAuthor={(target) =>
              pushRoute({ kind: "authorTag", sourceId: route.item.sourceId, mode: "author", target })
            }
            onSelectTag={(target) =>
              pushRoute({ kind: "authorTag", sourceId: route.item.sourceId, mode: "tag", target })
            }
          />
        );
      case "none":
        break;
    }

    switch (activeTab()) {
      case "discover":
        return <DiscoverPage onSelectMedia={openDetail} />;
      case "library":
        return <LibraryPage onGoDiscover={() => selectTab("discover")} onSelectMedia={openDetail} />;
      case "history":
        return <HistoryPage onGoDiscover={() => selectTab("discover")} onSelectMedia={openDetail} />;
      case "settings":
        return (
          <SettingsPage
            status={props.status}
            onReconnectEch={props.onReconnectEch}
            onSwitchDirect={props.onSwitchDirect}
            onOpenGallery={() => pushRoute({ kind: "gallery" })}
            onOpenSpike={() => pushRoute({ kind: "spike" })}
          />
        );
    }
  };

  const isFullscreenReader = () => {
    const kind = currentRoute().kind;
    return kind === "mangaReader" || kind === "illustrationViewer" || kind === "novelReader";
  };

  return (
    <View class="flex-1 w-full bg-background">
      {isFullscreenReader() ? (
        <View class="flex-1 w-full">{renderContent()}</View>
      ) : isWideLayout() ? (
        <View class="flex-1 w-full flex-row">
          <View class="w-56 bg-card border-r border-border justify-between">
            <View class="gap-1 p-3">
              {titleBar().height > 0 ? (
                <View
                  desktop={{ windowDrag: true }}
                  style={{ height: titleBar().height, paddingLeft: titleBar().left }}
                  class="justify-center px-2"
                >
                  <Text class="text-sm font-semibold text-foreground">zaobi</Text>
                </View>
              ) : (
                <View class="px-2 py-2">
                  <Text class="text-base font-semibold text-foreground">zaobi</Text>
                </View>
              )}

              {NAV_ITEMS.map((item) => (
                <ListItem
                  testID={`nav-${item.id}`}
                  leadingIcon={item.icon}
                  title={t(item.labelKey)}
                  selected={activeTab() === item.id && currentRoute().kind === "none"}
                  onPress={() => selectTab(item.id)}
                />
              ))}
            </View>

            <View class="p-3 gap-2">
              <Separator />
              <Badge
                testID="shell-network-mode"
                label={modeLabel()}
                tone={isEch() ? "success" : "warning"}
                icon={isEch() ? "shield-check" : "wifi-off"}
              />
            </View>
          </View>

          <View class="flex-1">{renderContent()}</View>
        </View>
      ) : (
        <View class="flex-1 w-full">
          <View class="flex-1 w-full">{renderContent()}</View>

          {currentRoute().kind === "none" ? (
            <View testID="mobile-tab-bar" class="border-t border-border bg-card px-2 py-1.5 items-center">
              <Tabs accessibilityLabel={t("nav.navigation")} class="w-full justify-around">
                {NAV_ITEMS.map((item) => (
                  <Tab
                    testID={`nav-${item.id}`}
                    selected={activeTab() === item.id}
                    label={t(item.labelKey)}
                    onPress={() => selectTab(item.id)}
                  />
                ))}
              </Tabs>
            </View>
          ) : null}
        </View>
      )}
    </View>
  );
}
