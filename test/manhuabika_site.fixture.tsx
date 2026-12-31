import { mount } from "nsh";
import { AppShell } from "../src/app/AppShell";
import { resetDiscoverStore } from "../src/core/discoverStore";
import { saveManhuabikaSession } from "../src/core/manhuabikaSession";
import { registerSource } from "../src/sources/registry";

resetDiscoverStore();
void saveManhuabikaSession("test-token", { email: "reader@example.com", name: "Reader" });
registerSource({
  id: "manhuabika",
  name: "哔咔漫画",
  kinds: ["manga"],
  async discover() {
    return {
      items: [
        {
          id: "manhuabika:mock-comic",
          sourceId: "manhuabika",
          externalId: "mock-comic",
          kind: "manga",
          title: "登录后可浏览",
          coverUrl: "asset:/icon.png",
          authors: [],
          tags: [],
          updatedAt: 1700000000000,
        },
      ],
      hasNext: false,
    };
  },
  async search() {
    return { items: [], hasNext: false };
  },
  async getDetail() {
    throw new Error("unexpected detail");
  },
});

mount(() => (
  <AppShell
    status={{
      mode: "ech",
      ready: true,
      configDomain: "cloudflare-ech.com",
      bootstrapDoh: "https://dns.alidns.com/dns-query",
      cfCidrCount: 22,
      expiresAt: 1700000000,
    }}
    onSelectNetworkMode={() => undefined}
  />
));
