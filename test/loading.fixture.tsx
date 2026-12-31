import { mount, Text, View } from "nsh";
import { SitePage } from "../src/pages/SitePage";
import { registerSource } from "../src/sources/registry";

registerSource({
  id: "loading-test",
  name: "Loading Test",
  kinds: ["novel"],
  async discover() {
    await new Promise<void>(() => undefined);
    return { items: [], hasNext: false };
  },
  async search() {
    return { items: [], hasNext: false };
  },
  async getDetail() {
    throw new Error("unexpected detail");
  },
});

const site = { id: "loading-test", name: "Loading Test", sourceIds: ["loading-test"] };

mount(() => (
  <View class="flex-1">
    <Text class="text-sm text-muted-foreground">Muted reference</Text>
    <SitePage
      site={site}
      onBack={() => undefined}
      onSectionChange={() => undefined}
      onSettings={() => undefined}
      onSelectMedia={() => undefined}
    />
  </View>
));
