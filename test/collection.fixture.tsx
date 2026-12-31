import { computed, mount, signal, Text, View } from "nsh";
import { allWorks, CollectionFilters, filterCollection } from "../src/components/CollectionFilters";

const entries = [
  { item: { sourceId: "pixiv", kind: "illustration" } },
  { item: { sourceId: "pixiv-novel", kind: "novel" } },
  { item: { sourceId: "banshanren", kind: "novel" } },
  { item: { sourceId: "unregistered", kind: "manga" } },
] as const;

function Fixture() {
  const filter = signal(allWorks);
  const filtered = computed(() => filterCollection(entries, filter()));
  return (
    <View class="flex-1">
      <CollectionFilters value={filter()} onChange={(next) => filter.set(next)} testIDPrefix="collection" />
      {filtered().map(({ item }) => <Text>{item.sourceId}</Text>)}
    </View>
  );
}

mount(() => <Fixture />);
