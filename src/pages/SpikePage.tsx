import { Image, List, Scroll, signal, Text, View } from "nsh";
import appIcon from "../../assets/icon.png";
import {
  clearResolvedImageCache,
  ImageCache,
  saveCachedImage,
  type ImageCacheStats,
  type ResolvedImage,
} from "../core/bridge";
import { formatBytes } from "../core/format";
import { t } from "../core/i18n";
import {
  Badge,
  Button,
  Empty,
  Field,
  Input,
  Separator,
  Surface,
  Tab,
  Tabs,
  Toggle,
  ToggleGroup,
} from "../ui";

export interface SpikePageProps {
  onClose?: () => void;
  /** Optional pre-resolved image (used in offline tests or local file verification). */
  initialImage?: ResolvedImage;
}

interface SampleListItem {
  id: string;
  index: number;
}

const SAMPLE_LIST_ITEMS: readonly SampleListItem[] = Array.from({ length: 60 }, (_, idx) => ({
  id: `spike-page-${idx + 1}`,
  index: idx + 1,
}));

const ZOOM_PAGES = [1, 2, 3, 4] as const;

export function SpikePage(props: SpikePageProps = {}) {
  const activeTab = signal("cache");

  return (
    <View class="flex-1 w-full bg-background">
      <View class="w-full max-w-3xl self-center px-5 pt-5 pb-3 gap-4">
        <View class="flex-row items-center justify-between gap-3">
          <View class="gap-0.5 flex-1">
            <Text class="text-2xl font-semibold text-foreground">{t("spike.title")}</Text>
            <Text class="text-sm text-muted-foreground">{t("spike.subtitle")}</Text>
          </View>
          {props.onClose ? (
            <Button testID="spike-close" variant="outline" size="sm" onPress={props.onClose}>
              {t("common.back")}
            </Button>
          ) : null}
        </View>

        <Tabs accessibilityLabel={t("spike.title")}>
          <Tab
            testID="spike-tab-cache"
            selected={activeTab() === "cache"}
            label={t("spike.tab.cache")}
            onPress={() => activeTab.set("cache")}
          />
          <Tab
            testID="spike-tab-list"
            selected={activeTab() === "list"}
            label={t("spike.tab.list")}
            onPress={() => activeTab.set("list")}
          />
          <Tab
            testID="spike-tab-zoom"
            selected={activeTab() === "zoom"}
            label={t("spike.tab.zoom")}
            onPress={() => activeTab.set("zoom")}
          />
        </Tabs>
      </View>

      <Separator />

      <View class="flex-1 w-full max-w-3xl self-center">
        {activeTab() === "cache" ? (
          <CacheSpikePanel initialImage={props.initialImage} />
        ) : activeTab() === "list" ? (
          <ListSpikePanel />
        ) : (
          <ZoomSpikePanel />
        )}
      </View>
    </View>
  );
}

function CacheSpikePanel(props: { initialImage?: ResolvedImage }) {
  const url = signal("https://httpbin.org/image/png");
  const referer = signal("");
  const loading = signal(false);
  const error = signal<string | null>(null);
  const notice = signal<string | null>(null);
  const resolved = signal<ResolvedImage | null>(props.initialImage ?? null);
  const decodedSize = signal<{ width: number; height: number } | null>(null);
  const stats = signal<ImageCacheStats | null>(null);
  let resolveRunId = 0;

  async function refreshStats() {
    try {
      stats.set(await ImageCache.stats());
    } catch (err) {
      error.set(err instanceof Error ? err.message : String(err));
    }
  }

  async function handleResolve() {
    const run = ++resolveRunId;
    loading.set(true);
    error.set(null);
    notice.set(null);
    decodedSize.set(null);
    try {
      const result = await ImageCache.resolve({
        url: url().trim(),
        referer: referer().trim() || undefined,
      });
      if (run !== resolveRunId) return;
      resolved.set(result);
      await refreshStats();
    } catch (err) {
      if (run !== resolveRunId) return;
      error.set(err instanceof Error ? err.message : String(err));
    } finally {
      if (run === resolveRunId) {
        loading.set(false);
      }
    }
  }

  async function handleClear() {
    error.set(null);
    notice.set(null);
    try {
      await ImageCache.clear();
      clearResolvedImageCache();
      resolved.set(null);
      decodedSize.set(null);
      await refreshStats();
    } catch (err) {
      error.set(err instanceof Error ? err.message : String(err));
    }
  }

  async function handleSave() {
    const current = resolved();
    if (!current) return;
    error.set(null);
    notice.set(null);
    try {
      const ext = current.mimeType.split("/")[1] || "png";
      const outcome = await saveCachedImage(current.localPath, `zaobi-spike.${ext}`);
      if (outcome.status === "saved") {
        notice.set(t("spike.cache.savedMessage", { path: outcome.savedPath }));
      } else if (outcome.status === "unsupported") {
        notice.set(t("spike.cache.saveUnsupported"));
      }
    } catch (err) {
      error.set(err instanceof Error ? err.message : String(err));
    }
  }

  void refreshStats();

  return (
    <Scroll class="flex-1 w-full">
      <View class="px-5 py-5 gap-4">
        <Surface variant="card" class="gap-3">
          <Field label={t("spike.cache.urlLabel")}>
            <Input
              testID="spike-url-input"
              value={url()}
              placeholder={t("spike.cache.urlPlaceholder")}
              onChange={({ value }) => url.set(value)}
            />
          </Field>

          <Field label={t("spike.cache.refererLabel")}>
            <Input
              testID="spike-referer-input"
              value={referer()}
              placeholder={t("spike.cache.refererPlaceholder")}
              onChange={({ value }) => referer.set(value)}
            />
          </Field>

          <View class="flex-row flex-wrap items-center gap-2">
            <Button
              testID="spike-resolve-btn"
              variant="primary"
              loading={loading()}
              leadingIcon="download"
              onPress={() => void handleResolve()}
            >
              {t("spike.cache.resolveAction")}
            </Button>
            <Button
              testID="spike-refresh-stats-btn"
              variant="outline"
              leadingIcon="refresh-cw"
              onPress={() => void refreshStats()}
            >
              {t("spike.cache.refreshStats")}
            </Button>
            <Button
              testID="spike-clear-cache-btn"
              variant="ghost"
              leadingIcon="trash"
              onPress={() => void handleClear()}
            >
              {t("spike.cache.clearCache")}
            </Button>
          </View>
        </Surface>

        <Surface variant="muted" class="flex-row items-center justify-between gap-3">
          <Text class="text-sm font-medium text-foreground">{t("spike.cache.statsTitle")}</Text>
          <Text testID="spike-cache-stats" class="text-sm text-muted-foreground tabular-nums">
            {stats()
              ? t("spike.cache.statsSummary", {
                  count: stats()!.entryCount,
                  size: formatBytes(stats()!.totalBytes),
                })
              : "—"}
          </Text>
        </Surface>

        {error() ? (
          <Surface variant="card" class="gap-1">
            <Text testID="spike-error" class="text-sm text-destructive">
              {error()}
            </Text>
          </Surface>
        ) : null}

        {notice() ? (
          <Surface variant="card" class="gap-1">
            <Text testID="spike-notice" class="text-sm text-foreground">
              {notice()}
            </Text>
          </Surface>
        ) : null}

        {resolved() ? (
          <Surface variant="card" class="gap-3">
            <View class="flex-row flex-wrap items-center justify-between gap-2">
              <Badge
                testID="spike-cache-badge"
                label={resolved()!.cached ? t("spike.cache.statusHit") : t("spike.cache.statusMiss")}
                tone={resolved()!.cached ? "success" : "primary"}
                icon="image"
              />
              <Button
                testID="spike-save-btn"
                variant="outline"
                size="sm"
                leadingIcon="download"
                onPress={() => void handleSave()}
              >
                {t("spike.cache.saveImage")}
              </Button>
            </View>

            <Image
              testID="spike-local-image"
              src={resolved()!.fileUrl}
              fadeDuration={0}
              class="w-full h-64 rounded-(--radius) bg-muted"
              style={{ objectFit: "contain" }}
              onLoad={({ size }) => decodedSize.set({ width: size.width, height: size.height })}
              onError={({ message }) => error.set(message)}
            />

            <Text testID="spike-decoded-size" class="text-xs text-muted-foreground tabular-nums">
              {decodedSize()
                ? t("spike.cache.loadedPixels", {
                    width: decodedSize()!.width,
                    height: decodedSize()!.height,
                  })
                : t("spike.cache.loadPending")}
            </Text>
            <Text class="text-xs text-muted-foreground tabular-nums">
              {`${resolved()!.mimeType} · ${resolved()!.width} × ${resolved()!.height} · ${formatBytes(resolved()!.byteSize)}`}
            </Text>
          </Surface>
        ) : (
          <Empty
            icon="image"
            title={t("spike.cache.emptyTitle")}
            description={t("spike.cache.emptyDescription")}
          />
        )}
      </View>
    </Scroll>
  );
}

function ListSpikePanel() {
  const columns = signal<1 | 2>(1);
  const prefetchRange = signal<string | null>(null);

  return (
    <View class="flex-1 w-full px-5 pt-4 gap-3">
      <View class="flex-row flex-wrap items-center justify-between gap-2">
        <ToggleGroup accessibilityLabel={t("spike.tab.list")}>
          <Toggle
            testID="spike-list-col-1"
            label={t("spike.list.singleColumn")}
            pressed={columns() === 1}
            onChange={() => columns.set(1)}
          />
          <Toggle
            testID="spike-list-col-2"
            label={t("spike.list.twoColumns")}
            pressed={columns() === 2}
            onChange={() => columns.set(2)}
          />
        </ToggleGroup>

        <Text testID="spike-prefetch-status" class="text-xs text-muted-foreground tabular-nums">
          {prefetchRange()
            ? t("spike.list.prefetchStatus", { range: prefetchRange()! })
            : t("spike.list.prefetchIdle")}
        </Text>
      </View>

      <List
        testID="spike-virtual-list"
        class="flex-1 w-full"
        each={SAMPLE_LIST_ITEMS}
        numColumns={columns()}
        estimatedItemSize={columns() === 1 ? 180 : 160}
        keyExtractor={(item) => item.id}
        contentClass="gap-3 pb-6"
        onPrefetch={({ first, last }) => prefetchRange.set(`${first + 1}–${last + 1}`)}
      >
        {(item) => (
          <Surface variant="card" class="flex-1 gap-2">
            <Image
              src={appIcon}
              fadeDuration={0}
              class="w-full h-32 rounded-md bg-muted"
              style={{ objectFit: "contain" }}
            />
            <Text class="text-sm font-medium text-foreground tabular-nums">
              {t("spike.list.itemTitle", { index: item().index })}
            </Text>
          </Surface>
        )}
      </List>
    </View>
  );
}

function ZoomSpikePanel() {
  const pageIndex = signal(0);
  const zoomScale = signal(1);
  const liveZoom = signal(1);
  const isZoomed = () => liveZoom() > 1.05;

  function goPrev() {
    if (isZoomed() || pageIndex() <= 0) return;
    pageIndex.update((i) => Math.max(0, i - 1));
  }

  function goNext() {
    if (isZoomed() || pageIndex() >= ZOOM_PAGES.length - 1) return;
    pageIndex.update((i) => Math.min(ZOOM_PAGES.length - 1, i + 1));
  }

  function setZoom(next: number) {
    zoomScale.set(next);
    liveZoom.set(next);
  }

  return (
    <View class="flex-1 w-full px-5 py-4 gap-3">
      <View class="flex-row flex-wrap items-center justify-between gap-2">
        <Text testID="spike-zoom-status" class="text-sm font-medium text-foreground tabular-nums">
          {t("spike.zoom.pageStatus", {
            current: pageIndex() + 1,
            total: ZOOM_PAGES.length,
            scale: liveZoom().toFixed(1),
          })}
        </Text>

        <View class="flex-row items-center gap-2">
          <Button
            testID="spike-zoom-1x"
            variant={zoomScale() === 1 ? "primary" : "outline"}
            size="sm"
            onPress={() => setZoom(1)}
          >
            {t("spike.zoom.reset")}
          </Button>
          <Button
            testID="spike-zoom-2x"
            variant={zoomScale() === 2 ? "primary" : "outline"}
            size="sm"
            onPress={() => setZoom(2)}
          >
            2×
          </Button>
          <Button
            testID="spike-zoom-3x"
            variant={zoomScale() === 3 ? "primary" : "outline"}
            size="sm"
            onPress={() => setZoom(3)}
          >
            3×
          </Button>
        </View>
      </View>

      <Scroll
        testID="spike-zoom-scroll"
        class="flex-1 w-full rounded-(--radius) bg-muted border border-border"
        minimumZoomScale={1}
        maximumZoomScale={4}
        zoomScale={zoomScale()}
        bouncesZoom
        centerContent
        onScroll={({ zoomScale: reported }) => liveZoom.set(reported)}
      >
        <View class="w-full items-center justify-center p-6 gap-3">
          <Image
            src={appIcon}
            fadeDuration={0}
            class="w-64 h-64 rounded-md"
            style={{ objectFit: "contain" }}
          />
          <Text class="text-sm text-muted-foreground tabular-nums">
            {t("spike.list.itemTitle", { index: ZOOM_PAGES[pageIndex()] })}
          </Text>
        </View>
      </Scroll>

      <View class="flex-row items-center justify-between gap-3">
        <Button
          testID="spike-zoom-prev"
          variant="outline"
          disabled={isZoomed() || pageIndex() === 0}
          onPress={goPrev}
        >
          {t("spike.zoom.prevPage")}
        </Button>
        <Text class="text-xs text-muted-foreground flex-1 text-center">
          {t("spike.zoom.hint")}
        </Text>
        <Button
          testID="spike-zoom-next"
          variant="outline"
          disabled={isZoomed() || pageIndex() === ZOOM_PAGES.length - 1}
          onPress={goNext}
        >
          {t("spike.zoom.nextPage")}
        </Button>
      </View>
    </View>
  );
}
