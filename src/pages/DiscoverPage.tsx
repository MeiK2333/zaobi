import { computed, Scroll, signal, Text, View } from "nsh";
import { MediaCard } from "../components/MediaCard";
import { t } from "../core/i18n";
import type { MediaItem, MediaKindFilter } from "../core/types";
import { listSources } from "../sources/registry";
import { Button, Empty, Input, Spinner, Toggle, ToggleGroup } from "../ui";

export interface DiscoverPageProps {
  onSelectMedia?: (item: MediaItem) => void;
}

export function DiscoverPage(props: DiscoverPageProps = {}) {
  const kind = signal<MediaKindFilter>("all");
  const selectedSourceId = signal<string | null>(null);
  const tab = signal<"popular" | "latest">("popular");
  const query = signal("");
  const items = signal<MediaItem[]>([]);
  const loading = signal(false);
  const error = signal<string | null>(null);
  const hasNext = signal(false);
  const nextCursor = signal<string | undefined>(undefined);
  const hasFetched = signal(false);
  let runId = 0;

  const availableSources = computed(() => listSources(kind()));
  const activeSource = computed(() => {
    const list = availableSources();
    const chosen = selectedSourceId();
    return list.find((s) => s.id === chosen) ?? list[0] ?? null;
  });

  async function fetchList(cursor?: string) {
    const source = activeSource();
    if (!source) {
      items.set([]);
      hasNext.set(false);
      return;
    }
    const targetKind = kind() === "all" ? source.kinds[0] : kind();
    const currentRun = ++runId;
    loading.set(true);
    error.set(null);
    hasFetched.set(true);
    try {
      const q = query().trim();
      const result = q
        ? await source.search(targetKind, q, cursor)
        : await source.discover(targetKind, tab(), cursor);
      if (currentRun !== runId) return;
      items.set(cursor ? [...items(), ...result.items] : result.items);
      hasNext.set(result.hasNext);
      nextCursor.set(result.nextCursor);
    } catch (err) {
      if (currentRun !== runId) return;
      error.set(err instanceof Error ? err.message : String(err));
    } finally {
      if (currentRun === runId) loading.set(false);
    }
  }

  return (
    <Scroll class="flex-1 w-full bg-background">
      <View class="w-full max-w-5xl self-center px-5 py-5 gap-4">
        <View class="flex-row flex-wrap items-center justify-between gap-3">
          <Text class="text-2xl font-semibold text-foreground">{t("discover.title")}</Text>
          <MediaKindFilterBar
            value={kind()}
            onChange={(next) => {
              kind.set(next);
              selectedSourceId.set(null);
              items.set([]);
              hasFetched.set(false);
            }}
            testIDPrefix="discover-filter"
          />
        </View>

        <View class="flex-row flex-wrap items-center gap-2">
          <View class="flex-1 min-w-52">
            <Input
              testID="discover-search"
              value={query()}
              placeholder={t("discover.searchPlaceholder")}
              onChange={({ value }) => query.set(value)}
              onSubmit={() => void fetchList()}
            />
          </View>
          <Button
            testID="discover-search-btn"
            variant="primary"
            leadingIcon="search"
            loading={loading()}
            onPress={() => void fetchList()}
          >
            {t("common.search")}
          </Button>
        </View>

        {availableSources().length > 0 ? (
          <View class="flex-row flex-wrap items-center justify-between gap-2">
            <ToggleGroup accessibilityLabel={t("discover.title")}>
              {availableSources().map((source) => (
                <Toggle
                  testID={`discover-source-${source.id}`}
                  label={source.name}
                  pressed={activeSource()?.id === source.id}
                  onChange={() => {
                    selectedSourceId.set(source.id);
                    void fetchList();
                  }}
                />
              ))}
            </ToggleGroup>

            <ToggleGroup accessibilityLabel={t("discover.tabPopular")}>
              <Toggle
                testID="discover-tab-popular"
                label={t("discover.tabPopular")}
                pressed={tab() === "popular"}
                onChange={() => {
                  tab.set("popular");
                  void fetchList();
                }}
              />
              <Toggle
                testID="discover-tab-latest"
                label={t("discover.tabLatest")}
                pressed={tab() === "latest"}
                onChange={() => {
                  tab.set("latest");
                  void fetchList();
                }}
              />
            </ToggleGroup>
          </View>
        ) : null}

        {availableSources().length === 0 ? (
          <Empty
            icon="compass"
            title={t("discover.emptyTitle")}
            description={t("discover.emptyDescription")}
          />
        ) : loading() && items().length === 0 ? (
          <View class="items-center justify-center py-10 gap-2">
            <Spinner />
            <Text class="text-sm text-muted-foreground">{t("ui.spinner.loading")}</Text>
          </View>
        ) : error() && items().length === 0 ? (
          <Empty
            icon="alert-circle"
            title={t("reader.loadFailed")}
            description={error()!}
            action={
              <Button variant="outline" onPress={() => void fetchList()}>
                {t("startup.action.retry")}
              </Button>
            }
          />
        ) : items().length === 0 ? (
          <Empty
            icon="compass"
            title={hasFetched() ? t("discover.noResults") : activeSource()!.name}
            description={t("discover.searchPlaceholder")}
            action={
              <Button testID="discover-load-btn" variant="outline" onPress={() => void fetchList()}>
                {t("common.refresh")}
              </Button>
            }
          />
        ) : (
          <View class="gap-4">
            <View class="flex-row flex-wrap gap-3">
              {items().map((item) => (
                <View class="w-44">
                  <MediaCard
                    item={item}
                    onPress={(selected) => props.onSelectMedia?.(selected)}
                  />
                </View>
              ))}
            </View>

            {hasNext() ? (
              <View class="items-center">
                <Button
                  testID="discover-load-more"
                  variant="outline"
                  loading={loading()}
                  onPress={() => void fetchList(nextCursor())}
                >
                  {t("discover.loadMore")}
                </Button>
              </View>
            ) : null}
          </View>
        )}
      </View>
    </Scroll>
  );
}

export function MediaKindFilterBar(props: {
  value: MediaKindFilter;
  onChange: (next: MediaKindFilter) => void;
  testIDPrefix: string;
}) {
  const options: ReadonlyArray<{ id: MediaKindFilter; labelKey: string }> = [
    { id: "all", labelKey: "media.all" },
    { id: "manga", labelKey: "media.manga" },
    { id: "illustration", labelKey: "media.illustration" },
    { id: "novel", labelKey: "media.novel" },
  ];

  return (
    <ToggleGroup accessibilityLabel={t("media.filterLabel")}>
      {options.map((opt) => (
        <Toggle
          testID={`${props.testIDPrefix}-${opt.id}`}
          label={t(opt.labelKey)}
          pressed={props.value === opt.id}
          onChange={() => props.onChange(opt.id)}
        />
      ))}
    </ToggleGroup>
  );
}
