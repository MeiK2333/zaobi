import { computed, type ImageAsset, platform, Scroll, View, windowSize } from "nsh";
import banshanrenIcon from "../../assets/sites/banshanren.png";
import jmIcon from "../../assets/sites/jm.png";
import mangacopyIcon from "../../assets/sites/mangacopy.png";
import manhuaguiIcon from "../../assets/sites/manhuagui.svg";
import pixivIcon from "../../assets/sites/pixiv.png";
import { t } from "../core/i18n";
import { listSites, type Site } from "../sites/registry";
import { getSource } from "../sources/registry";
import { ListItem, PageHeading } from "../ui";

const siteIcons: Record<string, ImageAsset> = {
  mangacopy: mangacopyIcon,
  manhuagui: manhuaguiIcon,
  jm: jmIcon,
  pixiv: pixivIcon,
  banshanren: banshanrenIcon,
};

/** The directory is local: opening Home never queries a content site. */
export function HomePage(props: { onOpen: (site: Site) => void }) {
  const columns = computed(() => {
    const width = windowSize().width;
    if (!platform.desktop || width < 600) return 1;
    return width >= 1080 ? 3 : 2;
  });
  const sites = computed(listSites);
  const gridClass = computed(() => {
    switch (columns()) {
      case 1: return "grid grid-cols-1 gap-3";
      case 2: return "grid grid-cols-2 gap-3";
      default: return "grid grid-cols-3 gap-3";
    }
  });

  return (
    <Scroll class="flex-1 w-full bg-background">
      <View class="max-w-5xl w-full self-center">
        <PageHeading title={t("site.title")} />
        <View class={`mx-4 mb-4 ${gridClass()}`}>
          {sites().map((site) => (
            <ListItem
              variant="entry"
              class="w-full"
              testID={`site-${site.id}`}
              title={site.name}
              subtitle={site.sourceIds.flatMap((id) => getSource(id)?.kinds ?? []).map((kind) => t(`media.${kind}`)).join(" · ")}
              leadingImage={siteIcons[site.id]}
              leadingIcon={siteIcons[site.id] ? undefined : "book-open"}
              onPress={() => props.onOpen(site)}
            />
          ))}
        </View>
      </View>
    </Scroll>
  );
}
