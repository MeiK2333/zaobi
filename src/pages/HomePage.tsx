import { computed, platform, Scroll, View, windowSize } from "nsh";
import { t } from "../core/i18n";
import { listSites, type Site } from "../sites/registry";
import { getSource } from "../sources/registry";
import { type IconName, ListItem, PageHeading } from "../ui";

const icons: Record<string, IconName> = {
  mangacopy: "layers", manhuagui: "library", jm: "panels", pixiv: "image", banshanren: "book-open",
};

/** The directory is local: opening Home never queries a content site. */
export function HomePage(props: { onOpen: (site: Site) => void }) {
  const columns = computed(() => {
    const width = windowSize().width;
    if (!platform.desktop || width < 600) return 1;
    return width >= 1080 ? 3 : 2;
  });
  const sites = computed(listSites);
  const rows = computed(() => {
    const count = columns();
    return Array.from({ length: Math.ceil(sites().length / count) }, (_, row) =>
      Array.from({ length: count }, (_, col) => sites()[row * count + col]),
    );
  });

  return (
    <Scroll class="flex-1 w-full bg-background">
      <View class="max-w-5xl w-full self-center">
        <PageHeading title={t("site.title")} />
        <View class="mx-4 mb-4 gap-3">
          {rows().map((row) => (
            <View class="flex-row gap-3">
              {row.map((site) => site ? (
                <ListItem
                  variant="entry"
                  class="flex-1"
                  testID={`site-${site.id}`}
                  title={site.name}
                  subtitle={site.sourceIds.flatMap((id) => getSource(id)?.kinds ?? []).map((kind) => t(`media.${kind}`)).join(" · ")}
                  leadingIcon={icons[site.id] ?? "book-open"}
                  onPress={() => props.onOpen(site)}
                />
              ) : <View class="flex-1" />)}
            </View>
          ))}
        </View>
      </View>
    </Scroll>
  );
}
