import { platform, Scroll, signal, Text, View } from "nsh";
import { exportBackup, importBackupFromFile, importBackupFromText } from "../core/backup";
import {
  clearResolvedImageCache,
  ImageCache,
  type EchStatus,
  type ImageCacheStats,
  type NetworkMode,
} from "../core/bridge";
import { requestErrorMessage } from "../core/errors";
import { formatBytes } from "../core/format";
import { localePreference, setLocalePreference, t } from "../core/i18n";
import {
  imageCacheLimitBytes,
  IMAGE_CACHE_LIMIT_LEVELS,
  UNLIMITED_IMAGE_CACHE_LIMIT,
  SITE_CONCURRENCY_LEVELS,
  siteConcurrencyLimit,
  setSiteConcurrencyLimit,
  downloadTasks,
  pauseDownloadTask,
  refreshDownloadTasks,
  removeDownloadTask,
  setImageCacheLimit,
} from "../core/store";
import { appearancePreference, setAppearancePreference } from "../core/theme";
import type { DownloadStatus, DownloadTask } from "../core/types";
import {
  networkSecurity,
  networkSecurityDescription,
} from "../components/NetworkStatusBadge";
import {
  Badge,
  Button,
  Dialog,
  Icon,
  IconButton,
  ListItem,
  Select,
  Separator,
  Slider,
  Surface,
  Textarea,
  Tooltip,
  Toggle,
  ToggleGroup,
} from "../ui";

export interface SettingsPageProps {
  status: EchStatus;
  onSelectNetworkMode: (mode: NetworkMode) => void;
  onOpenGallery: () => void;
  onOpenSpike: () => void;
}

function cacheLimitLabel(bytes: number): string {
  if (bytes === 0) return t("settings.storage.cacheDisabled");
  if (bytes === UNLIMITED_IMAGE_CACHE_LIMIT) return t("settings.storage.cacheUnlimited");
  return formatBytes(bytes);
}

function cacheLimitTickLabel(bytes: number): string {
  if (bytes === 0) return "0";
  return formatBytes(bytes).replace(" MB", "M").replace(" GB", "G");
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
  const cacheLimitSaving = signal(false);
  const cacheLimitError = signal<string | null>(null);
  const cacheLimitDialogOpen = signal(false);
  const cacheLimitDraftIndex = signal(1);
  const siteConcurrencySaving = signal(false);
  const siteConcurrencyError = signal<string | null>(null);
  const pendingRemoveDownload = signal<DownloadTask | null>(null);
  const removingDownload = signal(false);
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
      clearResolvedImageCache();
      await refreshCacheStats();
      clearDialogOpen.set(false);
    } finally {
      clearing.set(false);
    }
  }

  function cacheLimitDraftBytes(): number {
    return IMAGE_CACHE_LIMIT_LEVELS[cacheLimitDraftIndex()] ?? IMAGE_CACHE_LIMIT_LEVELS[1];
  }

  function openCacheLimitDialog() {
    const index = IMAGE_CACHE_LIMIT_LEVELS.findIndex((value) => value === imageCacheLimitBytes());
    cacheLimitDraftIndex.set(index >= 0 ? index : 1);
    cacheLimitError.set(null);
    cacheLimitDialogOpen.set(true);
  }

  async function confirmCacheLimit() {
    if (cacheLimitSaving()) return;
    const bytes = cacheLimitDraftBytes();
    cacheLimitSaving.set(true);
    cacheLimitError.set(null);
    try {
      await setImageCacheLimit(bytes);
      await refreshCacheStats();
      cacheLimitDialogOpen.set(false);
    } catch {
      cacheLimitError.set(t("settings.storage.cacheLimitError"));
    } finally {
      cacheLimitSaving.set(false);
    }
  }

  async function selectSiteConcurrency(limit: number) {
    if (siteConcurrencySaving() || limit === siteConcurrencyLimit()) return;
    siteConcurrencySaving.set(true);
    siteConcurrencyError.set(null);
    try {
      await setSiteConcurrencyLimit(limit);
    } catch {
      siteConcurrencyError.set(t("settings.network.siteConcurrencyError"));
    } finally {
      siteConcurrencySaving.set(false);
    }
  }

  async function confirmRemoveDownload() {
    const target = pendingRemoveDownload();
    if (!target || removingDownload()) return;
    removingDownload.set(true);
    try {
      await removeDownloadTask(target.id);
      pendingRemoveDownload.set(null);
    } finally {
      removingDownload.set(false);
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
        <View class="gap-2">
          <Text class="text-xs font-medium text-muted-foreground">{t("settings.section.network")}</Text>
          <Surface variant="card" class="gap-3">
            <ToggleGroup accessibilityLabel={t("settings.section.network")} class="w-full">
              <Toggle
                testID="settings-mode-strict"
                class="flex-1"
                icon="lock"
                label={t("network.status.strict")}
                pressed={activeSecurity() === "strict"}
                onChange={() => props.onSelectNetworkMode("ech")}
              />
              <Toggle
                testID="settings-mode-partial"
                class="flex-1"
                icon="shuffle"
                label={t("network.status.partial")}
                pressed={activeSecurity() === "partial"}
                onChange={() => props.onSelectNetworkMode("partial")}
              />
              <Toggle
                testID="settings-mode-direct"
                class="flex-1"
                icon="globe"
                label={t("network.status.direct")}
                pressed={activeSecurity() === "direct"}
                onChange={() => props.onSelectNetworkMode("direct")}
              />
            </ToggleGroup>
            <Text testID="network-mode-description" class="text-sm text-muted-foreground">
              {networkDescription()}
            </Text>

            <Separator />

            <View class="gap-2">
              <View class="flex-row items-center justify-between gap-3">
                <Text class="text-sm font-medium text-foreground">
                  {t("settings.network.siteConcurrency")}
                </Text>
                <Select
                  testID="settings-site-concurrency"
                  class="w-24"
                  accessibilityLabel={t("settings.network.siteConcurrency")}
                  items={SITE_CONCURRENCY_LEVELS.map((limit) => ({
                    value: String(limit),
                    label: String(limit),
                  }))}
                  value={String(siteConcurrencyLimit())}
                  disabled={siteConcurrencySaving()}
                  onChange={({ value }) => {
                    if (value !== null) void selectSiteConcurrency(Number(value));
                  }}
                />
              </View>
              {siteConcurrencyError() ? (
                <Text accessibilityLiveRegion="polite" class="text-xs text-destructive">
                  {siteConcurrencyError()}
                </Text>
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
            <View class="flex-row flex-wrap items-center gap-2">
              <View class="flex-1 min-w-36 flex-row flex-wrap items-center gap-2">
                <Text class="text-sm font-medium text-foreground">
                  {t("settings.storage.imageCacheTitle")}
                </Text>
                <Text testID="settings-cache-stats" class="text-sm text-muted-foreground tabular-nums">
                  {stats()
                    ? t("settings.storage.imageCacheUsage", {
                        used: formatBytes(stats()!.totalBytes),
                        limit: cacheLimitLabel(imageCacheLimitBytes()),
                      })
                    : "—"}
                </Text>
              </View>
              <View class="flex-row items-center gap-1">
              <IconButton
                testID="settings-cache-limit-open"
                icon="settings"
                accessibilityLabel={t("settings.storage.openCacheLimit")}
                tooltip={<Tooltip text={t("settings.storage.openCacheLimit")} />}
                onPress={openCacheLimitDialog}
              />
              <IconButton
                testID="settings-refresh-cache"
                icon="refresh-cw"
                accessibilityLabel={t("settings.storage.refreshCache")}
                tooltip={<Tooltip text={t("settings.storage.refreshCache")} />}
                onPress={() => void refreshCacheStats()}
              />
              <IconButton
                testID="settings-clear-cache"
                icon="trash"
                variant="destructive"
                accessibilityLabel={t("settings.storage.clearCache")}
                tooltip={<Tooltip text={t("settings.storage.clearCache")} />}
                onPress={() => clearDialogOpen.set(true)}
              />
              </View>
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
                        {`${task.progress} / ${task.total}${task.errorMsg ? ` · ${requestErrorMessage(task.errorMsg)}` : ""}`}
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
                        testID={`settings-download-remove-${task.id}`}
                        variant="destructive"
                        size="sm"
                        onPress={() => pendingRemoveDownload.set(task)}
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
        open={cacheLimitDialogOpen()}
        onOpenChange={({ open }) => {
          cacheLimitDialogOpen.set(open);
          if (!open) cacheLimitError.set(null);
        }}
        title={t("settings.storage.cacheLimit")}
        description={t("settings.storage.cacheLimitDescription")}
        footer={
          <>
            <Button variant="outline" onPress={() => cacheLimitDialogOpen.set(false)}>
              {t("common.cancel")}
            </Button>
            <Button
              testID="settings-cache-limit-done"
              variant="primary"
              loading={cacheLimitSaving()}
              onPress={() => void confirmCacheLimit()}
            >
              {t("common.done")}
            </Button>
          </>
        }
      >
        <View class="gap-3">
          <View class="flex-row items-center justify-between gap-2">
            <Text class="text-sm text-muted-foreground">
              {t("settings.storage.cacheLimitCurrent")}
            </Text>
            <Text testID="settings-cache-limit-value" class="text-base font-semibold text-foreground tabular-nums">
              {cacheLimitLabel(cacheLimitDraftBytes())}
            </Text>
          </View>
          <Slider
            testID="settings-cache-limit-slider"
            value={cacheLimitDraftIndex()}
            min={0}
            max={IMAGE_CACHE_LIMIT_LEVELS.length - 1}
            step={1}
            disabled={cacheLimitSaving()}
            accessibilityLabel={t("settings.storage.cacheLimitSlider", {
              value: cacheLimitLabel(cacheLimitDraftBytes()),
            })}
            onChange={({ value }) => {
              const next = Math.max(0, Math.min(IMAGE_CACHE_LIMIT_LEVELS.length - 1, Math.round(value)));
              cacheLimitDraftIndex.set(next);
            }}
          />
          <View class="flex-row items-start justify-between px-1">
            {IMAGE_CACHE_LIMIT_LEVELS.map((bytes, index) => (
              <View class="items-center gap-1">
                {bytes === UNLIMITED_IMAGE_CACHE_LIMIT ? (
                  <Icon
                    name="infinity"
                    size="xs"
                    tone={cacheLimitDraftIndex() === index ? "primary" : "muted"}
                  />
                ) : (
                  <Text
                    class={
                      cacheLimitDraftIndex() === index
                        ? "text-xs font-medium text-foreground"
                        : "text-xs text-muted-foreground"
                    }
                  >
                    {cacheLimitTickLabel(bytes)}
                  </Text>
                )}
              </View>
            ))}
          </View>
          {cacheLimitError() ? (
            <Text accessibilityLiveRegion="polite" class="text-xs text-destructive">
              {cacheLimitError()}
            </Text>
          ) : null}
        </View>
      </Dialog>

      <Dialog
        role="alertdialog"
        open={clearDialogOpen()}
        onOpenChange={({ open }) => {
          if (!clearing()) clearDialogOpen.set(open);
        }}
        title={t("settings.storage.clearDialogTitle")}
        description={t("settings.storage.clearDialogDescription")}
        footer={
          <>
            <Button
              testID="settings-clear-cancel"
              variant="outline"
              disabled={clearing()}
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
        role="alertdialog"
        open={pendingRemoveDownload() !== null}
        onOpenChange={({ open }) => {
          if (!open && !removingDownload()) pendingRemoveDownload.set(null);
        }}
        title={t("settings.downloads.removeDialogTitle")}
        description={
          pendingRemoveDownload()
            ? t("settings.downloads.removeDialogDescription", {
                title: pendingRemoveDownload()!.title,
              })
            : undefined
        }
        footer={
          <>
            <Button
              testID="settings-download-remove-cancel"
              variant="outline"
              disabled={removingDownload()}
              onPress={() => pendingRemoveDownload.set(null)}
            >
              {t("common.cancel")}
            </Button>
            <Button
              testID="settings-download-remove-confirm"
              variant="destructive"
              loading={removingDownload()}
              onPress={() => void confirmRemoveDownload()}
            >
              {t("settings.downloads.removeConfirm")}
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
