import { effect, platform, signal, View, windowSize } from "nsh";
import { createNavStack, NavPage, NavStack } from "nsh/base";
import { Menu, titleBar } from "nsh/desktop";
import { BackHandler } from "nsh/mobile";
import type { EchStatus, NetworkMode } from "../core/bridge";
import { invalidateDiscover } from "../core/discoverStore";
import { t, type TranslationKey } from "../core/i18n";
import type { AppTab, Chapter, ImageAsset, MediaItem, NamedRef } from "../core/types";
import { NetworkStatusBadge } from "../components/NetworkStatusBadge";
import { AuthorTagPage } from "../pages/AuthorTagPage";
import { DetailPage } from "../pages/DetailPage";
import { DownloadsPage } from "../pages/DownloadsPage";
import { HomePage } from "../pages/HomePage";
import { ManhuabikaSettingsPage } from "../pages/ManhuabikaSettingsPage";
import { SitePage } from "../pages/SitePage";
import { PixivSettingsPage } from "../pages/PixivSettingsPage";
import type { Site } from "../sites/registry";
import { HistoryPage } from "../pages/HistoryPage";
import { LibraryPage } from "../pages/LibraryPage";
import { SettingsPage } from "../pages/SettingsPage";
import { SpikePage } from "../pages/SpikePage";
import { IllustrationViewer } from "../readers/illustration/IllustrationViewer";
import { MangaReader } from "../readers/manga/MangaReader";
import { NovelReader } from "../readers/novel/NovelReader";
import { Gallery, type IconName, ListItem, Separator, Tab, Tabs } from "../ui";

export interface AppShellProps {
  status: EchStatus;
  onSelectNetworkMode: (mode: NetworkMode) => void;
}

type ShellRoute =
  | { kind: "root" }
  | { kind: "site"; site: Site }
  | { kind: "pixivSettings" }
  | { kind: "manhuabikaSettings" }
  | { kind: "gallery" }
  | { kind: "spike" }
  | { kind: "downloads" }
  | { kind: "detail"; item: MediaItem }
  | { kind: "authorTag"; sourceId: string; mode: "author" | "tag"; target: NamedRef }
  | { kind: "mangaReader"; item: MediaItem; chapters: Chapter[]; chapterIndex: number; initialPage?: number; initialFraction?: number }
  | {
      kind: "novelReader";
      item: MediaItem;
      chapters: Chapter[];
      chapterIndex: number;
      initialBlockIndex?: number;
      initialCharOffset?: number;
      initialScrollY?: number;
    }
  | { kind: "illustrationViewer"; item: MediaItem; images: ImageAsset[]; initialIndex: number };

interface NavItemConfig {
  id: AppTab;
  labelKey: TranslationKey;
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
  const nav = createNavStack<ShellRoute>([{ kind: "root" }]);

  const currentRoute = (): ShellRoute => {
    const routes = nav.routes();
    return routes[routes.length - 1] ?? { kind: "root" };
  };

  function pushRoute(route: ShellRoute) {
    nav.push(route);
  }

  function popRoute() {
    if (nav.routes().length > 1) {
      nav.pop();
    }
  }

  function selectTab(tab: AppTab) {
    if (nav.routes().length > 1) {
      nav.popToRoot();
    }
    activeTab.set(tab);
  }

  // On Android, let NavStack pop pushed pages natively (preserving predictive back),
  // and return non-discover root tabs to Discover before allowing the app to exit.
  if (platform.os === "android") {
    BackHandler.on("press", () => {
      if (nav.routes().length > 1) {
        return false;
      }
      if (activeTab() !== "discover") {
        selectTab("discover");
        return true;
      }
      return false;
    });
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
  const openDetail = (item: MediaItem) => pushRoute({ kind: "detail", item });
  const openSite = (site: Site) => {
    for (const id of site.sourceIds) invalidateDiscover(id);
    pushRoute({ kind: "site", site });
  };

  const renderRootTab = () => {
    switch (activeTab()) {
      case "discover":
        return <HomePage onOpen={openSite} />;
      case "library":
        return (
          <LibraryPage
            onGoDiscover={() => selectTab("discover")}
            onSelectMedia={openDetail}
            onOpenDownloads={() => pushRoute({ kind: "downloads" })}
          />
        );
      case "history":
        return <HistoryPage onGoDiscover={() => selectTab("discover")} onSelectMedia={openDetail} />;
      case "settings":
        return (
          <SettingsPage
            status={props.status}
            onSelectNetworkMode={props.onSelectNetworkMode}
            onOpenDownloads={() => pushRoute({ kind: "downloads" })}
            onOpenGallery={() => pushRoute({ kind: "gallery" })}
            onOpenSpike={() => pushRoute({ kind: "spike" })}
          />
        );
    }
  };

  const renderRoute = (route: ShellRoute) => {
    switch (route.kind) {
      case "site":
        return (
          <SitePage
            site={route.site}
            active={currentRoute() === route}
            onBack={popRoute}
            onSettings={() =>
              pushRoute(
                route.site.id === "manhuabika"
                  ? { kind: "manhuabikaSettings" }
                  : { kind: "pixivSettings" },
              )
            }
            onSelectMedia={openDetail}
          />
        );
      case "pixivSettings":
        return <PixivSettingsPage onBack={popRoute} />;
      case "manhuabikaSettings":
        return <ManhuabikaSettingsPage onBack={popRoute} />;
      case "gallery":
        return <Gallery onClose={popRoute} />;
      case "spike":
        return <SpikePage onClose={popRoute} />;
      case "downloads":
        return <DownloadsPage onBack={popRoute} onSelectMedia={openDetail} />;
      case "detail":
        return (
          <DetailPage
            item={route.item}
            onBack={popRoute}
            onOpenMangaReader={(item, chapters, chapterIndex, initialPage, initialFraction) =>
              pushRoute({ kind: "mangaReader", item, chapters, chapterIndex, initialPage, initialFraction })
            }
            onOpenIllustrationViewer={(item, images, initialIndex) =>
              pushRoute({ kind: "illustrationViewer", item, images, initialIndex })
            }
            onOpenNovelReader={(
              item,
              chapters,
              chapterIndex,
              initialBlockIndex,
              initialCharOffset,
              initialScrollY,
            ) =>
              pushRoute({
                kind: "novelReader",
                item,
                chapters,
                chapterIndex,
                initialBlockIndex,
                initialCharOffset,
                initialScrollY,
              })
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
            initialFraction={route.initialFraction}
            onClose={popRoute}
          />
        );
      case "novelReader":
        return (
          <NovelReader
            item={route.item}
            chapters={route.chapters}
            initialChapterIndex={route.chapterIndex}
            initialBlockIndex={route.initialBlockIndex}
            initialCharOffset={route.initialCharOffset}
            initialScrollY={route.initialScrollY}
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
      case "root":
        return (
          <View class="flex-1 w-full">
            <View class="flex-1 w-full">{renderRootTab()}</View>
            {!isWideLayout() ? (
              <View testID="mobile-tab-bar" class="border-t border-border bg-card items-center">
                <Tabs accessibilityLabel={t("nav.navigation")} class="w-full">
                  {NAV_ITEMS.map((item) => (
                    <Tab
                      testID={`nav-${item.id}`}
                      selected={activeTab() === item.id}
                      label={t(item.labelKey)}
                      icon={item.icon}
                      class="flex-1"
                      onPress={() => selectTab(item.id)}
                    />
                  ))}
                </Tabs>
              </View>
            ) : null}
          </View>
        );
    }
  };

  const isFullscreenReader = () => {
    const kind = currentRoute().kind;
    return kind === "mangaReader" || kind === "illustrationViewer" || kind === "novelReader";
  };

  return (
    <View class="flex-1 w-full bg-background flex-row">
      {isWideLayout() && !isFullscreenReader() ? (
        <View class="w-56 bg-card border-r border-border justify-between">
          <View class="gap-1 p-3">
            {titleBar().height > 0 ? (
              <View
                desktop={{ windowDrag: true }}
                style={{ height: titleBar().height, paddingLeft: titleBar().left }}
                class="justify-center px-2"
              />
            ) : null}

            {NAV_ITEMS.map((item) => (
              <ListItem
                testID={`nav-${item.id}`}
                leadingIcon={item.icon}
                title={t(item.labelKey)}
                selected={activeTab() === item.id && currentRoute().kind === "root"}
                onPress={() => selectTab(item.id)}
              />
            ))}
          </View>

          <View class="p-3 gap-2">
            <Separator />
            <NetworkStatusBadge status={props.status} testID="shell-network-mode" />
          </View>
        </View>
      ) : null}

      <View class="flex-1 w-full">
        <NavStack testID="app-nav-stack" state={nav} class="flex-1 w-full">
          {(route) => (
            <NavPage headerVisible={false}>
              {renderRoute(route)}
            </NavPage>
          )}
        </NavStack>
      </View>
    </View>
  );
}
