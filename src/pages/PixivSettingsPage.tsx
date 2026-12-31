import { cleanup, Scroll, signal, Text, View } from "nsh";
import { invalidatePixivSearch } from "../core/discoverStore";
import { t } from "../core/i18n";
import {
  IMAGE_SITES, SEARCH_SITES, pixivImageSite, pixivSearchSite,
  setPixivImageSite, setPixivSearchSite,
} from "../core/pixivSettings";
import {
  testPixivSites,
  type PixivSpeedGroup,
  type PixivSpeedMeasurement,
  type PixivSpeedReport,
} from "../core/pixivSpeedTest";
import { nativeHttpTransport } from "../sources/types";
import {
  Badge,
  Button,
  Field,
  PageContainer,
  PageHeading,
  SectionHeading,
  Select,
  Separator,
  Spinner,
  Surface,
} from "../ui";

export type PixivSpeedTestRunner = () => Promise<PixivSpeedReport>;

export interface PixivSettingsPageProps {
  onBack: () => void;
  /** Runs the site speed test. Defaults to real requests through the native HTTP transport. */
  speedTest?: PixivSpeedTestRunner;
}

function option(value: string) {
  return { value, label: value === "official" ? t("site.official") : value };
}

function siteLabel(value: string): string {
  return value === "official" ? t("site.official") : value;
}

function speedGroup(
  group: PixivSpeedGroup,
  label: string,
  results: readonly PixivSpeedMeasurement[],
  fastest: string | undefined,
  imageUnavailable: boolean,
) {
  return (
    <View class="gap-1">
      <Text class="text-xs font-medium text-muted-foreground">{label}</Text>
      {imageUnavailable ? (
        <Text class="text-xs text-muted-foreground">{t("site.speed.imageUnavailable")}</Text>
      ) : (
        results.map((result) => (
          <View
            testID={`pixiv-speed-${result.group}-${result.site}`}
            class="flex-row items-center gap-2"
          >
            <View class="flex-1 flex-row items-center gap-2">
              <Text class="text-sm text-foreground">{siteLabel(result.site)}</Text>
              {result.status === "ok" && result.site === fastest ? (
                <Badge label={t("site.speed.fastest")} tone="success" />
              ) : null}
            </View>
            {result.status === "ok" && result.latencyMs !== undefined ? (
              <Text class="text-xs text-muted-foreground tabular-nums">
                {t("site.speed.latencyMs", { ms: result.latencyMs })}
              </Text>
            ) : (
              <Badge label={t("site.speed.failed")} tone="destructive" />
            )}
          </View>
        ))
      )}
    </View>
  );
}

function speedReportView(report: PixivSpeedReport) {
  return (
    <View accessibilityLiveRegion="polite" class="gap-3">
      <Text class="text-xs font-medium text-muted-foreground">{t("site.speed.results")}</Text>
      {speedGroup("search", t("site.search"), report.search, report.fastest.search, false)}
      {speedGroup(
        "image",
        t("site.image"),
        report.image,
        report.fastest.image,
        report.imageUnavailable,
      )}
    </View>
  );
}

/** Both sections share these two independent preferences. No implicit fallback. */
export function PixivSettingsPage(props: PixivSettingsPageProps) {
  const saving = signal(false);
  const failed = signal<"search" | "image" | null>(null);
  const speedTesting = signal(false);
  const speedFailed = signal(false);
  const speed = signal<PixivSpeedReport | null>(null);
  let speedRunId = 0;
  let disposed = false;
  cleanup(() => {
    disposed = true;
  });

  async function change(kind: "search" | "image", value: string | null) {
    if (!value || saving() || value === (kind === "search" ? pixivSearchSite() : pixivImageSite())) return;
    saving.set(true);
    failed.set(null);
    try {
      if (kind === "search") {
        await setPixivSearchSite(value);
      } else {
        await setPixivImageSite(value);
      }
      invalidatePixivSearch();
    } catch {
      failed.set(kind);
    } finally {
      saving.set(false);
    }
  }

  async function runSpeedTest() {
    if (speedTesting()) return;
    const runId = ++speedRunId;
    speedTesting.set(true);
    speedFailed.set(false);
    try {
      const report = await (props.speedTest
        ?? (() => testPixivSites({ transport: nativeHttpTransport })))();
      if (disposed || runId !== speedRunId) return;
      speed.set(report);
    } catch {
      if (disposed || runId !== speedRunId) return;
      speedFailed.set(true);
    } finally {
      if (!disposed && runId === speedRunId) {
        speedTesting.set(false);
      }
    }
  }

  return (
    <View class="flex-1 w-full bg-background">
      <PageHeading title={t("site.settings")} width="narrow" onBack={props.onBack} />
      <Scroll class="flex-1 w-full">
        <PageContainer width="narrow" class="gap-6">
          <Surface variant="card" class="gap-4">
            <Field label={t("site.search")} hint={t("site.searchHint")} error={failed() === "search" ? t("site.failed") : undefined}>
              <Select accessibilityLabel={t("site.search")} items={SEARCH_SITES.map(option)} value={pixivSearchSite()}
                disabled={saving()} onChange={({ value }) => void change("search", value)} />
            </Field>
            <Separator />
            <Field label={t("site.image")} hint={t("site.imageHint")} error={failed() === "image" ? t("site.failed") : undefined}>
              <Select accessibilityLabel={t("site.image")} items={IMAGE_SITES.map(option)} value={pixivImageSite()}
                disabled={saving()} onChange={({ value }) => void change("image", value)} />
            </Field>
          </Surface>

          <View class="gap-2">
            <SectionHeading title={t("site.speed.title")} />
            <Surface variant="card" class="gap-3">
              <View class="flex-row items-start gap-3">
                <View class="flex-1 gap-0.5">
                  <Text class="text-sm font-medium text-foreground">{t("site.speed.title")}</Text>
                  <Text class="text-xs text-muted-foreground">{t("site.speed.hint")}</Text>
                </View>
                <Button
                  variant="outline"
                  leadingIcon="clock"
                  loading={speedTesting()}
                  onPress={() => void runSpeedTest()}
                >
                  {t("site.speed.action")}
                </Button>
              </View>
              {speedTesting() ? (
                <View accessibilityLiveRegion="polite" class="flex-row items-center gap-2">
                  <Spinner size="xs" accessibilityLabel={t("site.speed.testing")} />
                  <Text class="text-sm text-muted-foreground">{t("site.speed.testing")}</Text>
                </View>
              ) : speedFailed() ? (
                <Text accessibilityLiveRegion="polite" class="text-xs text-destructive">
                  {t("site.speed.actionFailed")}
                </Text>
              ) : null}
              {speed() ? speedReportView(speed()!) : null}
            </Surface>
          </View>
        </PageContainer>
      </Scroll>
    </View>
  );
}
