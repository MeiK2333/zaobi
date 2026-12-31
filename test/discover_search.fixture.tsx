import { mount, View } from "nsh";
import { invalidatePixivSearch } from "../src/core/discoverStore";
import { SitePage } from "../src/pages/SitePage";
import { listSites } from "../src/sites/registry";
import { registerSource } from "../src/sources/registry";
import { Button } from "../src/ui";

let site = "official";
registerSource({
  id: "pixiv", name: "Pixiv", kinds: ["illustration"],
  browseTabs: ["daily", "rookie"], searchOrders: ["latest", "oldest"],
  async discover() { return { items: [], hasNext: false }; },
  async search(kind, query, _cursor, order) {
    return {
      items: [{
        id: "pixiv:1", sourceId: "pixiv", externalId: "1", kind, title: `${site}:${query}:${order ?? "default"}`,
        coverUrl: "asset:/icon.png", authors: [], tags: [], updatedAt: 0,
      }],
      hasNext: false,
    };
  },
  async getDetail() { throw new Error("unexpected detail"); },
});
registerSource({
  id: "pixiv-novel", name: "Pixiv Novel", kinds: ["novel"],
  browseTabs: ["daily", "latest"], searchOrders: ["latest", "oldest"],
  async discover() { return { items: [], hasNext: false }; },
  async search() { throw new Error("unexpected search"); },
  async getDetail() { throw new Error("unexpected detail"); },
});

const siteInfo = listSites().find((item) => item.id === "pixiv")!;

mount(() => (
  <View class="flex-1">
    <Button onPress={() => {
      site = "alternate";
      invalidatePixivSearch();
    }}>Change endpoint</Button>
    <SitePage
      site={siteInfo}
      onBack={() => undefined}
      onSectionChange={() => undefined}
      onSettings={() => undefined}
      onSelectMedia={() => undefined}
    />
  </View>
));
