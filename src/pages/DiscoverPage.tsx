import { effect, Scroll, Text, View, windowSize } from "nsh";
import { MediaGrid } from "../components/MediaCard";
import { discoverStore } from "../core/discoverStore";
import { t, type TranslationKey } from "../core/i18n";
import type { MediaItem } from "../core/types";
import { getSource } from "../sources/registry";
import type { BrowseTab, SearchOrder } from "../sources/types";
import { Button, Empty, Input, Spinner, Toggle, ToggleGroup } from "../ui";

export interface DiscoverPageProps {
  /** The owning platform mounts a fresh page keyed by this section's source ID. */
  sourceId: string;
  /** NavStack keeps covered pages mounted. Only the visible page should start a search. */
  active?: boolean;
  onSelectMedia?: (item: MediaItem) => void;
}

const BROWSE_LABELS: Record<BrowseTab, TranslationKey> = {
  popular: "discover.tabPopular",
  latest: "discover.tabLatest",
  daily: "discover.tabDaily",
  rookie: "discover.tabRookie",
  weekly: "discover.tabWeekly",
  recommended: "discover.tabRecommended",
  updated: "discover.tabUpdated",
};

const ORDER_LABELS: Record<SearchOrder, TranslationKey> = {
  latest: "discover.tabLatest",
  oldest: "discover.oldest",
  popular: "discover.tabPopular",
  relevance: "discover.relevance",
  views: "discover.views",
  favorites: "discover.favorites",
  updated: "discover.tabUpdated",
  length: "discover.length",
};

export function DiscoverPage(props: DiscoverPageProps) {
  const browse = discoverStore(props.sourceId);
  effect(() => {
    if (props.active !== false) void browse.activate();
  });

  return (
    <Scroll
      class="flex-1 w-full bg-background"
      contentOffset={{ y: browse.scrollY() }}
      onScrollEnd={({ offset }) => browse.setScrollY(offset.y)}
    >
      <View
        class={
          windowSize().width < 640
            ? "w-full max-w-5xl self-center px-3 py-4 gap-4"
            : "w-full max-w-5xl self-center px-5 py-5 gap-4"
        }
      >
        <View class="flex-row flex-wrap items-center gap-2">
          <View class="flex-1 min-w-52">
            <Input
              testID="discover-search"
              value={browse.draft()}
              accessibilityLabel={t("discover.searchPlaceholder")}
              placeholder={t("discover.searchPlaceholder")}
              onChange={({ value }) => browse.setDraft(value)}
              onSubmit={() => void browse.submit()}
            />
          </View>
          <Button
            testID="discover-search-btn"
            variant="primary"
            leadingIcon="search"
            onPress={() => void browse.submit()}
          >
            {t("common.search")}
          </Button>
        </View>

        <View class="flex-row flex-wrap items-center gap-2">
          {browse.searching() ? (
            <View class="flex-row flex-wrap items-center gap-3">
              <Button testID="discover-end-search" variant="ghost" onPress={() => void browse.endSearch()}>
                {t("discover.endSearch")}
              </Button>
              {browse.searchOrders().length > 0 ? (
                <ToggleGroup accessibilityLabel={t("discover.sort")}>
                  {browse.searchOrders().map((order) => (
                    <Toggle
                      testID={`discover-order-${order}`}
                      label={t(ORDER_LABELS[order])}
                      pressed={browse.order() === order}
                      onChange={() => void browse.selectOrder(order)}
                    />
                  ))}
                </ToggleGroup>
              ) : null}
            </View>
          ) : browse.browseTabs().length > 1 ? (
            <ToggleGroup accessibilityLabel={t("site.browse")}>
              {browse.browseTabs().map((tab) => (
                <Toggle
                  testID={`discover-tab-${tab}`}
                  label={t(BROWSE_LABELS[tab])}
                  pressed={browse.browseTab() === tab}
                  onChange={() => void browse.selectTab(tab)}
                />
              ))}
            </ToggleGroup>
          ) : null}
        </View>

        {browse.items().length > 0 ? (
          <MediaGrid items={browse.items()} onSelect={(item) => props.onSelectMedia?.(item)} />
        ) : null}

        {!getSource(props.sourceId) ? (
          <Empty
            icon="compass"
            title={t("discover.emptyTitle")}
            description={t("discover.emptyDescription")}
          />
        ) : browse.error() !== null ? (
          <Empty
            icon="alert-circle"
            title={t("reader.loadFailed")}
            description={browse.error()!}
            action={
              <Button variant="outline" onPress={() => void browse.retry()}>
                {t("startup.action.retry")}
              </Button>
            }
          />
        ) : browse.loading() ? (
          <View class="items-center justify-center gap-2">
            <Spinner />
            <Text class="text-sm text-muted-foreground">{t("ui.spinner.loading")}</Text>
          </View>
        ) : browse.hasNext() ? (
          <View class="items-center">
            <Button testID="discover-load-more" variant="outline" onPress={() => void browse.loadMore()}>
              {t("discover.loadMore")}
            </Button>
          </View>
        ) : browse.items().length === 0 ? (
          <Empty
            icon="compass"
            title={t("discover.noResults")}
            description={t("discover.searchPlaceholder")}
            action={
              <Button variant="outline" onPress={() => void browse.submit()}>
                {t("common.refresh")}
              </Button>
            }
          />
        ) : null}
      </View>
    </Scroll>
  );
}
