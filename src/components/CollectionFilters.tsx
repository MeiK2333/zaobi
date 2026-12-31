import { View } from "nsh";
import { t } from "../core/i18n";
import type { MediaItem, MediaKindFilter } from "../core/types";
import { listSites } from "../sites/registry";
import { Select, Toggle, ToggleGroup } from "../ui";

export interface CollectionFilter {
  siteId: string;
  kind: MediaKindFilter;
}

export const allWorks: CollectionFilter = { siteId: "all", kind: "all" };

/** Keep legacy sources visible in the aggregate even when their site is no longer registered. */
export function filterCollection<T extends { item?: Pick<MediaItem, "sourceId" | "kind"> }>(
  entries: readonly T[],
  { siteId, kind }: CollectionFilter,
): T[] {
  const site = siteId === "all" ? undefined : listSites().find((candidate) => candidate.id === siteId);
  return entries.filter(({ item }) =>
    item && (kind === "all" || item.kind === kind) && (siteId === "all" || site?.sourceIds.includes(item.sourceId)),
  );
}

/** The owning library or history page keeps its own selection until unmounted. */
export function CollectionFilters(props: {
  value: CollectionFilter;
  onChange: (value: CollectionFilter) => void;
  testIDPrefix: string;
}) {
  const kinds: readonly MediaKindFilter[] = ["all", "manga", "illustration", "novel"];
  return (
    <View class="flex-row flex-wrap items-center gap-3">
      <Select
        accessibilityLabel={t("site.filter")}
        testID={`${props.testIDPrefix}-site`}
        items={[
          { value: "all", label: t("site.all") },
          ...listSites().map((site) => ({ value: site.id, label: site.name })),
        ]}
        value={props.value.siteId}
        onChange={({ value }) => props.onChange({ ...props.value, siteId: value ?? "all" })}
      />
      <ToggleGroup accessibilityLabel={t("media.filterLabel")} class="flex-wrap">
        {kinds.map((kind) => (
          <Toggle
            testID={`${props.testIDPrefix}-${kind}`}
            label={t(`media.${kind}`)}
            pressed={props.value.kind === kind}
            onChange={() => props.onChange({ ...props.value, kind })}
          />
        ))}
      </ToggleGroup>
    </View>
  );
}
