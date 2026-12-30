import { effect, platform, signal, Text, View, windowSize } from "nsh";
import { Menu, titleBar } from "nsh/desktop";
import type { EchStatus } from "../core/bridge";
import { t } from "../core/i18n";
import type { AppTab } from "../core/types";
import { DiscoverPage } from "../pages/DiscoverPage";
import { HistoryPage } from "../pages/HistoryPage";
import { LibraryPage } from "../pages/LibraryPage";
import { SettingsPage } from "../pages/SettingsPage";
import { SpikePage } from "../pages/SpikePage";
import { Badge, Gallery, type IconName, ListItem, Separator, Tab, Tabs } from "../ui";

export interface AppShellProps {
  status: EchStatus;
  onReconnectEch: () => void;
  onSwitchDirect: () => void;
}

interface NavItemConfig {
  id: AppTab;
  labelKey: string;
  icon: IconName;
  symbol: string;
  shortcut: string;
}

const NAV_ITEMS: readonly NavItemConfig[] = [
  { id: "discover", labelKey: "nav.discover", icon: "compass", symbol: "safari", shortcut: "mod+1" },
  { id: "library", labelKey: "nav.library", icon: "bookmark", symbol: "books.vertical", shortcut: "mod+2" },
  { id: "history", labelKey: "nav.history", icon: "clock", symbol: "clock", shortcut: "mod+3" },
  { id: "settings", labelKey: "nav.settings", icon: "settings", symbol: "gearshape", shortcut: "mod+4" },
];

export function AppShell(props: AppShellProps) {
  const activeTab = signal<AppTab>("discover");
  const activeTool = signal<"none" | "gallery" | "spike">("none");

  function selectTab(tab: AppTab) {
    activeTool.set("none");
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

  const renderContent = () => {
    if (activeTool() === "gallery") {
      return <Gallery onClose={() => activeTool.set("none")} />;
    }
    if (activeTool() === "spike") {
      return <SpikePage onClose={() => activeTool.set("none")} />;
    }
    switch (activeTab()) {
      case "discover":
        return <DiscoverPage />;
      case "library":
        return <LibraryPage onGoDiscover={() => selectTab("discover")} />;
      case "history":
        return <HistoryPage onGoDiscover={() => selectTab("discover")} />;
      case "settings":
        return (
          <SettingsPage
            status={props.status}
            onReconnectEch={props.onReconnectEch}
            onSwitchDirect={props.onSwitchDirect}
            onOpenGallery={() => activeTool.set("gallery")}
            onOpenSpike={() => activeTool.set("spike")}
          />
        );
    }
  };

  return (
    <View class="flex-1 w-full bg-background">
      {isWideLayout() ? (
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
                  selected={activeTab() === item.id && activeTool() === "none"}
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

          {activeTool() === "none" ? (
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
