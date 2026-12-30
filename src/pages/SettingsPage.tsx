import { Scroll, signal, Text, View } from "nsh";
import { ImageCache, type EchStatus, type ImageCacheStats } from "../core/bridge";
import { localePreference, setLocalePreference, t } from "../core/i18n";
import { appearancePreference, setAppearancePreference } from "../core/theme";
import {
  Badge,
  Button,
  Dialog,
  ListItem,
  Separator,
  Surface,
  Toggle,
  ToggleGroup,
} from "../ui";

export interface SettingsPageProps {
  status: EchStatus;
  onReconnectEch: () => void;
  onSwitchDirect: () => void;
  onOpenGallery: () => void;
  onOpenSpike: () => void;
}

export function SettingsPage(props: SettingsPageProps) {
  const stats = signal<ImageCacheStats | null>(null);
  const clearDialogOpen = signal(false);
  const clearing = signal(false);
  const isEch = () => props.status.mode === "ech";
  const modeLabel = () =>
    isEch()
      ? t("network.status.echReady", { count: props.status.cfCidrCount })
      : t("network.status.directMode");

  async function refreshCacheStats() {
    try {
      stats.set(await ImageCache.stats());
    } catch {
      // Keep previous stats if unavailable in test environment.
    }
  }

  async function confirmClearCache() {
    clearing.set(true);
    try {
      await ImageCache.clear();
      await refreshCacheStats();
      clearDialogOpen.set(false);
    } finally {
      clearing.set(false);
    }
  }

  void refreshCacheStats();

  return (
    <Scroll class="flex-1 w-full bg-background">
      <View class="w-full max-w-3xl self-center px-5 py-5 gap-6">
        <Text class="text-2xl font-semibold text-foreground">{t("settings.title")}</Text>

        <View class="gap-2">
          <Text class="text-xs font-medium text-muted-foreground">{t("settings.section.network")}</Text>
          <Surface variant="card" class="gap-3">
            <Badge
              testID="network-mode"
              label={modeLabel()}
              tone={isEch() ? "success" : "warning"}
              icon={isEch() ? "shield-check" : "wifi-off"}
            />
            <View class="flex-row flex-wrap items-center gap-2">
              <Button
                testID="settings-reconnect-ech"
                variant="outline"
                size="sm"
                leadingIcon="refresh-cw"
                onPress={props.onReconnectEch}
              >
                {t("settings.network.reconnectEch")}
              </Button>
              {isEch() ? (
                <Button
                  testID="settings-use-direct"
                  variant="ghost"
                  size="sm"
                  leadingIcon="wifi-off"
                  onPress={props.onSwitchDirect}
                >
                  {t("settings.network.useDirect")}
                </Button>
              ) : null}
            </View>
          </Surface>
        </View>

        <View class="gap-2">
          <Text class="text-xs font-medium text-muted-foreground">{t("settings.section.appearance")}</Text>
          <Surface variant="card" class="gap-4">
            <View class="gap-2">
              <Text class="text-sm font-medium text-foreground">{t("appearance.label")}</Text>
              <ToggleGroup accessibilityLabel={t("appearance.label")}>
                <Toggle
                  testID="settings-theme-system"
                  label={t("appearance.system")}
                  pressed={appearancePreference() === "system"}
                  onChange={() => void setAppearancePreference("system")}
                />
                <Toggle
                  testID="settings-theme-light"
                  label={t("appearance.light")}
                  pressed={appearancePreference() === "light"}
                  onChange={() => void setAppearancePreference("light")}
                />
                <Toggle
                  testID="settings-theme-dark"
                  label={t("appearance.dark")}
                  pressed={appearancePreference() === "dark"}
                  onChange={() => void setAppearancePreference("dark")}
                />
              </ToggleGroup>
            </View>

            <Separator />

            <View class="gap-2">
              <Text class="text-sm font-medium text-foreground">{t("language.label")}</Text>
              <ToggleGroup accessibilityLabel={t("language.label")}>
                <Toggle
                  testID="settings-lang-system"
                  label={t("language.system")}
                  pressed={localePreference() === "system"}
                  onChange={() => void setLocalePreference("system")}
                />
                <Toggle
                  testID="settings-lang-zh"
                  label={t("language.zhCN")}
                  pressed={localePreference() === "zh-CN"}
                  onChange={() => void setLocalePreference("zh-CN")}
                />
                <Toggle
                  testID="settings-lang-en"
                  label={t("language.en")}
                  pressed={localePreference() === "en"}
                  onChange={() => void setLocalePreference("en")}
                />
              </ToggleGroup>
            </View>
          </Surface>
        </View>

        <View class="gap-2">
          <Text class="text-xs font-medium text-muted-foreground">{t("settings.section.storage")}</Text>
          <Surface variant="card" class="gap-3">
            <View class="flex-row items-center justify-between gap-3">
              <Text class="text-sm font-medium text-foreground">
                {t("settings.storage.imageCacheTitle")}
              </Text>
              <Text testID="settings-cache-stats" class="text-sm text-muted-foreground tabular-nums">
                {stats()
                  ? t("settings.storage.imageCacheSummary", {
                      count: stats()!.entryCount,
                      kb: Math.round(stats()!.totalBytes / 1024),
                    })
                  : "—"}
              </Text>
            </View>
            <View class="flex-row flex-wrap items-center gap-2">
              <Button
                testID="settings-refresh-cache"
                variant="outline"
                size="sm"
                leadingIcon="refresh-cw"
                onPress={() => void refreshCacheStats()}
              >
                {t("common.refresh")}
              </Button>
              <Button
                testID="settings-clear-cache"
                variant="ghost"
                size="sm"
                leadingIcon="trash"
                onPress={() => clearDialogOpen.set(true)}
              >
                {t("settings.storage.clearCache")}
              </Button>
            </View>
          </Surface>
        </View>

        <View class="gap-2">
          <Text class="text-xs font-medium text-muted-foreground">{t("settings.section.developer")}</Text>
          <Surface variant="card" class="gap-1 p-2">
            <ListItem
              testID="open-gallery"
              leadingIcon="info"
              title={t("common.openGallery")}
              subtitle={t("settings.developer.gallerySubtitle")}
              onPress={props.onOpenGallery}
            />
            <Separator />
            <ListItem
              testID="open-spike"
              leadingIcon="image"
              title={t("common.openSpike")}
              subtitle={t("settings.developer.spikeSubtitle")}
              onPress={props.onOpenSpike}
            />
          </Surface>
        </View>
      </View>

      <Dialog
        open={clearDialogOpen()}
        onOpenChange={({ open }) => clearDialogOpen.set(open)}
        title={t("settings.storage.clearDialogTitle")}
        description={t("settings.storage.clearDialogDescription")}
        footer={
          <>
            <Button
              testID="settings-clear-cancel"
              variant="outline"
              onPress={() => clearDialogOpen.set(false)}
            >
              {t("common.cancel")}
            </Button>
            <Button
              testID="settings-clear-confirm"
              variant="destructive"
              loading={clearing()}
              onPress={() => void confirmClearCache()}
            >
              {t("settings.storage.clearConfirm")}
            </Button>
          </>
        }
      />
    </Scroll>
  );
}
