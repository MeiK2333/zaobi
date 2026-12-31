import { mount, signal, Text, View } from "nsh";
import { ImageCache } from "../src/core/bridge";
import type { MediaItem } from "../src/core/types";
import { MangaImage } from "../src/readers/manga/MangaImage";
import { Button } from "../src/ui";

const item: MediaItem = {
  id: "demo:1", kind: "manga", title: "Demo", sourceId: "demo", externalId: "1",
  authors: [], tags: [], updatedAt: 0, coverUrl: "",
};

ImageCache.resolve = async () => {
  await new Promise<void>(resolve => setTimeout(resolve, 5000));
  throw new Error("offline");
};

mount(() => {
  const failures = signal(0);
  const enabled = signal(false);
  const page = signal(7);
  return (
    <View class="flex-1">
      <Text>{`Failures: ${failures()}`}</Text>
      <Button onPress={() => enabled.set(true)}>Load</Button>
      <Button onPress={() => page.set(8)}>Next</Button>
      <View class="flex-1">
        <MangaImage
          asset={{ url: `fixture:page-${page()}` }} item={item} page={page()} enabled={enabled()}
          visibleTop={100} visibleHeight={200}
          onFailed={() => failures.set(failures() + 1)}
        />
      </View>
    </View>
  );
});
