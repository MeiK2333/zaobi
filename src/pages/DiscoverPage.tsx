import { Scroll, signal, Text, View } from "nsh";
import { t } from "../core/i18n";
import type { MediaKindFilter } from "../core/types";
import { Empty, Input, Toggle, ToggleGroup } from "../ui";

export function DiscoverPage() {
  const kind = signal<MediaKindFilter>("all");
  const query = signal("");

  return (
    <Scroll class="flex-1 w-full bg-background">
      <View class="w-full max-w-5xl self-center px-5 py-5 gap-4">
        <View class="flex-row flex-wrap items-center justify-between gap-3">
          <Text class="text-2xl font-semibold text-foreground">{t("discover.title")}</Text>
          <MediaKindFilterBar value={kind()} onChange={(next) => kind.set(next)} testIDPrefix="discover-filter" />
        </View>

        <Input
          testID="discover-search"
          value={query()}
          placeholder={t("discover.searchPlaceholder")}
          onChange={({ value }) => query.set(value)}
        />

        <Empty
          icon="compass"
          title={t("discover.emptyTitle")}
          description={t("discover.emptyDescription")}
        />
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
