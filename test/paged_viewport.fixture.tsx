import { mount, signal, Text, View } from "nsh";
import { PagedViewport } from "../src/readers/manga/PagedViewport";
import demoIcon from "../assets/icon.png";

const iconUrl = demoIcon.url;
const spreads = [[{ url: iconUrl }], [{ url: iconUrl }, { url: iconUrl }]];

mount(() => {
  const step = signal(0);
  const menu = signal(false);
  const scale = signal(1);
  return (
    <View class="flex-1">
      <PagedViewport spreads={spreads} index={step()} firstPage={step()} rtl={menu()}
        item={{ id: "s:m", sourceId: "s", externalId: "m", kind: "manga", title: "Demo",
          coverUrl: iconUrl, authors: [], tags: [], updatedAt: 0 }}
        onMenu={() => menu.set(!menu())} onStep={delta => step.set(step() + delta)} onZoom={scale.set}
        onReady={() => {}} onRead={() => {}} />
      <Text>{`${step()}:${menu() ? "rtl" : "ltr"}:${scale()}`}</Text>
    </View>
  );
});
