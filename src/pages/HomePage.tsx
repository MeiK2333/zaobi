import { computed, type ImageAsset, platform, Scroll, View, windowSize } from "nsh";
import ao3Icon from "../../assets/sites/ao3.svg";
import asianfanficsIcon from "../../assets/sites/asianfanfics.png";
import banshanrenIcon from "../../assets/sites/banshanren.png";
import biquge365Icon from "../../assets/sites/biquge365.png";
import d8zwIcon from "../../assets/sites/d8zw.png";
import dingdianXiaoshuoIcon from "../../assets/sites/dingdian_xiaoshuo.png";
import dushu96Icon from "../../assets/sites/dushu96.png";
import ehentaiIcon from "../../assets/sites/ehentai.png";
import jmIcon from "../../assets/sites/jm.png";
import manhuabikaIcon from "../../assets/sites/manhuabika.png";
import mangacopyIcon from "../../assets/sites/mangacopy.png";
import manhuaguiIcon from "../../assets/sites/manhuagui.svg";
import nhentaiIcon from "../../assets/sites/nhentai.svg";
import pixivIcon from "../../assets/sites/pixiv.png";
import royalroadIcon from "../../assets/sites/royalroad.png";
import wuxiaworldIcon from "../../assets/sites/wuxiaworld.png";
import xbiqugeInfoIcon from "../../assets/sites/xbiquge_info.png";
import { t } from "../core/i18n";
import { listSites, type Site } from "../sites/registry";
import { getSource } from "../sources/registry";
import { ListItem, PageContainer, PageHeading } from "../ui";

const siteIcons: Record<string, ImageAsset> = {
  mangacopy: mangacopyIcon,
  manhuagui: manhuaguiIcon,
  jm: jmIcon,
  manhuabika: manhuabikaIcon,
  nhentai: nhentaiIcon,
  ehentai: ehentaiIcon,
  pixiv: pixivIcon,
  banshanren: banshanrenIcon,
  dushu96: dushu96Icon,
  dingdian_xiaoshuo: dingdianXiaoshuoIcon,
  asianfanfics: asianfanficsIcon,
  ao3: ao3Icon,
  wuxiaworld: wuxiaworldIcon,
  royalroad: royalroadIcon,
  // These three sites publish only a wordmark or a shared CMS favicon; their
  // tiles use the brand colour and first character of the site wordmark.
  biquge365: biquge365Icon,
  d8zw: d8zwIcon,
  xbiquge_info: xbiqugeInfoIcon,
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
    <View class="flex-1 w-full bg-background">
      <PageHeading title={t("nav.discover")} />
      <Scroll class="flex-1 w-full">
        <PageContainer>
          <View class={gridClass()}>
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
        </PageContainer>
      </Scroll>
    </View>
  );
}
