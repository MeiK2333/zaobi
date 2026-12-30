import { Scroll, Text, View } from "nsh";
import { MediaCard } from "../components/MediaCard";
import {
  activeDiscoverSource,
  availableDiscoverSources,
  discoverError,
  discoverHasFetched,
  discoverHasNext,
  discoverItems,
  discoverKind,
  discoverLoading,
  discoverNextCursor,
  discoverQuery,
  discoverScrollY,
  discoverTab,
  fetchDiscoverList,
  selectDiscoverSource,
  setDiscoverKind,
  setDiscoverQuery,
  setDiscoverScrollY,
  setDiscoverTab,
} from "../core/discoverStore";
import { t } from "../core/i18n";
import type { MediaItem, MediaKindFilter } from "../core/types";
import { Button, Empty, Input, Spinner, Toggle, ToggleGroup } from "../ui";

export interface DiscoverPageProps {
  onSelectMedia?: (item: MediaItem) => void;
}

export function DiscoverPage(props: DiscoverPageProps = {}) {
  return (
    <Scroll
      class="flex-1 w-full bg-background"
      contentOffset={{ y: discoverScrollY() }}
      onScrollEnd={({ offset }) => setDiscoverScrollY(offset.y)}
    >
      <View class="w-full max-w-5xl self-center px-5 py-5 gap-4">
        <View class="flex-row flex-wrap items-center justify-between gap-3">
          <Text class="text-2xl font-semibold text-foreground">{t("discover.title")}</Text>
          <MediaKindFilterBar
            value={discoverKind()}
            onChange={(next) => setDiscoverKind(next)}
            testIDPrefix="discover-filter"
          />
        </View>

        <View class="flex-row flex-wrap items-center gap-2">
          <View class="flex-1 min-w-52">
            <Input
              testID="discover-search"
              value={discoverQuery()}
              placeholder={t("discover.searchPlaceholder")}
              onChange={({ value }) => setDiscoverQuery(value)}
              onSubmit={() => void fetchDiscoverList()}
            />
          </View>
          <Button
            testID="discover-search-btn"
            variant="primary"
            leadingIcon="search"
            loading={discoverLoading()}
            onPress={() => void fetchDiscoverList()}
          >
            {t("common.search")}
          </Button>
        </View>

        {availableDiscoverSources().length > 0 ? (
          <View class="flex-row flex-wrap items-center justify-between gap-2">
            <ToggleGroup accessibilityLabel={t("discover.title")}>
              {availableDiscoverSources().map((source) => (
                <Toggle
                  testID={`discover-source-${source.id}`}
                  label={source.name}
                  pressed={activeDiscoverSource()?.id === source.id}
                  onChange={() => selectDiscoverSource(source.id)}
                />
              ))}
            </ToggleGroup>

            <ToggleGroup accessibilityLabel={t("discover.tabPopular")}>
              <Toggle
                testID="discover-tab-popular"
                label={t("discover.tabPopular")}
                pressed={discoverTab() === "popular"}
                onChange={() => setDiscoverTab("popular")}
              />
              <Toggle
                testID="discover-tab-latest"
                label={t("discover.tabLatest")}
                pressed={discoverTab() === "latest"}
                onChange={() => setDiscoverTab("latest")}
              />
            </ToggleGroup>
          </View>
        ) : null}

        {availableDiscoverSources().length === 0 ? (
          <Empty
            icon="compass"
            title={t("discover.emptyTitle")}
            description={t("discover.emptyDescription")}
          />
        ) : discoverLoading() && discoverItems().length === 0 ? (
          <View class="items-center justify-center py-10 gap-2">
            <Spinner />
            <Text class="text-sm text-muted-foreground">{t("ui.spinner.loading")}</Text>
          </View>
        ) : discoverError() && discoverItems().length === 0 ? (
          <Empty
            icon="alert-circle"
            title={t("reader.loadFailed")}
            description={discoverError()!}
            action={
              <Button variant="outline" onPress={() => void fetchDiscoverList()}>
                {t("startup.action.retry")}
              </Button>
            }
          />
        ) : discoverItems().length === 0 ? (
          <Empty
            icon="compass"
            title={discoverHasFetched() ? t("discover.noResults") : activeDiscoverSource()!.name}
            description={t("discover.searchPlaceholder")}
            action={
              <Button testID="discover-load-btn" variant="outline" onPress={() => void fetchDiscoverList()}>
                {t("common.refresh")}
              </Button>
            }
          />
        ) : (
          <View class="gap-4">
            <View class="flex-row flex-wrap gap-3">
              {discoverItems().map((item) => (
                <View class="w-44">
                  <MediaCard
                    item={item}
                    onPress={(selected) => props.onSelectMedia?.(selected)}
                  />
                </View>
              ))}
            </View>

            {discoverHasNext() ? (
              <View class="items-center">
                <Button
                  testID="discover-load-more"
                  variant="outline"
                  loading={discoverLoading()}
                  onPress={() => void fetchDiscoverList(discoverNextCursor())}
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
