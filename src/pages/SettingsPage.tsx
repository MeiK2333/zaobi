import { platform, Scroll, signal, Text, View } from "nsh";
import { exportBackup, importBackupFromFile, importBackupFromText } from "../core/backup";
import { ImageCache, type EchStatus, type ImageCacheStats, type NetworkMode } from "../core/bridge";
import { formatBytes } from "../core/format";
import { localePreference, setLocalePreference, t } from "../core/i18n";
import {
  downloadTasks,
  pauseDownloadTask,
  refreshDownloadTasks,
  removeDownloadTask,
} from "../core/store";
import { appearancePreference, setAppearancePreference } from "../core/theme";
import type { DownloadStatus } from "../core/types";
import {
  NetworkStatusBadge,
  networkSecurity,
  networkSecurityDescription,
} from "../components/NetworkStatusBadge";
import {
  Badge,
  Button,
  Dialog,
  ListItem,
  Separator,
  Surface,
  Textarea,
  Toggle,
  ToggleGroup,
} from "../ui";

export interface SettingsPageProps {
  status: EchStatus;
  onSelectNetworkMode: (mode: NetworkMode) => void;
  onReconnectEch: () => void;
  onOpenGallery: () => void;
  onOpenSpike: () => void;
}

function downloadTone(status: DownloadStatus) {
  switch (status) {
    case "completed":
      return "success" as const;
    case "failed":
      return "destructive" as const;
    case "paused":
      return "warning" as const;
    case "downloading":
      return "primary" as const;
    default:
      return "neutral" as const;
  }
}

export function SettingsPage(props: SettingsPageProps) {
  const stats = signal<ImageCacheStats | null>(null);
  const clearDialogOpen = signal(false);
  const clearing = signal(false);
  const importDialogOpen = signal(false);
  const importText = signal("");
  const backupNotice = signal<string | null>(null);
  const backupError = signal<string | null>(null);
  const busyBackup = signal(false);

  const activeSecurity = () => networkSecurity(props.status.mode);
  const networkDescription = () => networkSecurityDescription(activeSecurity());

  async function refreshCacheStats() {
    try {
      stats.set(await ImageCache.stats());
    } catch {
      // Keep previous stats if unavailable.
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

  async function handleExportBackup() {
    busyBackup.set(true);
    backupNotice.set(null);
    backupError.set(null);
    try {
      const outcome = await exportBackup();
      if (outcome.status === "saved") {
        backupNotice.set(t("settings.backup.exportedFile", { path: outcome.path }));
      } else if (outcome.status === "copied") {
        backupNotice.set(t("settings.backup.exportedClipboard", { length: outcome.length }));
      }
    } catch (err) {
      backupError.set(err instanceof Error ? err.message : String(err));
    } finally {
      busyBackup.set(false);
    }
  }

  async function handleImportFile() {
    busyBackup.set(true);
    backupNotice.set(null);
    backupError.set(null);
    try {
      const result = await importBackupFromFile();
      if (result) {
        backupNotice.set(
          t("settings.backup.importedSummary", {
            library: result.libraryCount,
            history: result.historyCount,
            settings: result.settingsCount,
          }),
        );
      }
    } catch (err) {
      backupError.set(err instanceof Error ? err.message : String(err));
    } finally {
      busyBackup.set(false);
    }
  }

  async function handleImportText() {
    busyBackup.set(true);
    backupNotice.set(null);
    backupError.set(null);
    try {
      const result = await importBackupFromText(importText());
      backupNotice.set(
        t("settings.backup.importedSummary", {
          library: result.libraryCount,
          history: result.historyCount,
          settings: result.settingsCount,
        }),
      );
      importText.set("");
      importDialogOpen.set(false);
    } catch (err) {
      backupError.set(err instanceof Error ? err.message : String(err));
    } finally {
      busyBackup.set(false);
    }
  }

  void refreshCacheStats();
  void refreshDownloadTasks().catch(() => undefined);

  return (
    <Scroll class="flex-1 w-full bg-background">
      <View class="w-full max-w-3xl self-center px-5 py-5 gap-6">
        <Text class="text-2xl font-semibold text-foreground">{t("settings.title")}</Text>

        <View class="gap-2">
          <Text class="text-xs font-medium text-muted-foreground">{t("settings.section.network")}</Text>
          <Surface variant="card" class="gap-3">
            <NetworkStatusBadge status={props.status} testID="network-mode" />
            <ToggleGroup accessibilityLabel={t("settings.section.network")}>
              <Toggle
                testID="settings-mode-strict"
                label={t("network.status.strict")}
                pressed={activeSecurity() === "strict"}
                onChange={() => props.onSelectNetworkMode("ech")}
              />
              <Toggle
                testID="settings-mode-partial"
                label={t("network.status.partial")}
                pressed={activeSecurity() === "partial"}
                onChange={() => props.onSelectNetworkMode("partial")}
              />
              <Toggle
                testID="settings-mode-direct"
                label={t("network.status.direct")}
                pressed={activeSecurity() === "direct"}
                onChange={() => props.onSelectNetworkMode("direct")}
              />
            </ToggleGroup>
            <Text testID="network-mode-description" class="text-sm text-muted-foreground">
              {networkDescription()}
            </Text>
            {activeSecurity() !== "direct" ? (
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
              </View>
            ) : null}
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
                      size: formatBytes(stats()!.totalBytes),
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
          <View class="flex-row items-center justify-between">
            <Text class="text-xs font-medium text-muted-foreground">
              {t("settings.section.downloads")}
            </Text>
            <Button
              testID="settings-refresh-downloads"
              variant="ghost"
              size="sm"
              leadingIcon="refresh-cw"
              onPress={() => void refreshDownloadTasks()}
            >
              {t("common.refresh")}
            </Button>
          </View>
          <Surface variant="card" class="gap-2">
            {downloadTasks().length === 0 ? (
              <Text class="text-sm text-muted-foreground">{t("settings.downloads.empty")}</Text>
            ) : (
              downloadTasks().map((task, idx) => (
                <View class="gap-2">
                  {idx > 0 ? <Separator /> : null}
                  <View class="flex-row flex-wrap items-center justify-between gap-2">
                    <View class="flex-1 min-w-44 gap-1">
                      <Text class="text-sm font-medium text-foreground line-clamp-1">{task.title}</Text>
                      <Text class="text-xs text-muted-foreground tabular-nums">
                        {`${task.progress} / ${task.total}${task.errorMsg ? ` · ${task.errorMsg}` : ""}`}
                      </Text>
                    </View>
                    <View class="flex-row items-center gap-2">
                      <Badge
                        label={t(`settings.downloads.status.${task.status}`)}
                        tone={downloadTone(task.status)}
                      />
                      {task.status === "queued" || task.status === "downloading" ? (
                        <Button
                          variant="outline"
                          size="sm"
                          onPress={() => void pauseDownloadTask(task.id)}
                        >
                          {t("settings.downloads.pause")}
                        </Button>
                      ) : null}
                      <Button
                        variant="ghost"
                        size="sm"
                        onPress={() => void removeDownloadTask(task.id)}
                      >
                        {t("gallery.button.delete")}
                      </Button>
                    </View>
                  </View>
                </View>
              ))
            )}
          </Surface>
        </View>

        <View class="gap-2">
          <Text class="text-xs font-medium text-muted-foreground">{t("settings.section.backup")}</Text>
          <Surface variant="card" class="gap-3">
            <Text class="text-sm text-muted-foreground">{t("settings.backup.description")}</Text>
            <View class="flex-row flex-wrap items-center gap-2">
              <Button
                testID="settings-backup-export"
                variant="outline"
                size="sm"
                leadingIcon="download"
                loading={busyBackup()}
                onPress={() => void handleExportBackup()}
              >
                {t("settings.backup.exportAction")}
              </Button>
              {platform.desktop ? (
                <Button
                  testID="settings-backup-import-file"
                  variant="outline"
                  size="sm"
                  loading={busyBackup()}
                  onPress={() => void handleImportFile()}
                >
                  {t("settings.backup.importFileAction")}
                </Button>
              ) : null}
              <Button
                testID="settings-backup-import-text"
                variant="ghost"
                size="sm"
                onPress={() => importDialogOpen.set(true)}
              >
                {t("settings.backup.importTextAction")}
              </Button>
            </View>
            {backupNotice() ? (
              <Text testID="settings-backup-notice" class="text-xs text-foreground">
                {backupNotice()}
              </Text>
            ) : null}
            {backupError() ? (
              <Text testID="settings-backup-error" class="text-xs text-destructive">
                {backupError()}
              </Text>
            ) : null}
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

      <Dialog
        open={importDialogOpen()}
        onOpenChange={({ open }) => importDialogOpen.set(open)}
        title={t("settings.backup.importDialogTitle")}
        description={t("settings.backup.importDialogDescription")}
        footer={
          <>
            <Button variant="outline" onPress={() => importDialogOpen.set(false)}>
              {t("common.cancel")}
            </Button>
            <Button
              testID="settings-backup-import-confirm"
              variant="primary"
              loading={busyBackup()}
              onPress={() => void handleImportText()}
            >
              {t("settings.backup.importConfirm")}
            </Button>
          </>
        }
      >
        <Textarea
          testID="settings-backup-textarea"
          value={importText()}
          placeholder={t("settings.backup.importPlaceholder")}
          onChange={({ value }) => importText.set(value)}
        />
      </Dialog>
    </Scroll>
  );
}
