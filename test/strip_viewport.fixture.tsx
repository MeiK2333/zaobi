import { mount, signal, Text, View } from "nsh";
import { StripViewport } from "../src/readers/manga/StripViewport";
import { Button } from "../src/ui";

const pages = [100, 400, 100, 200, 100].map((height, i) => ({
  width: 100, height,
  url: `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="100" height="${height}"><title>${i}</title></svg>`)}`,
}));

mount(() => {
  const status = signal("");
  const seek = signal<{ id: number; progress: number } | null>(null);
  const menu = signal(false);
  const step = signal(0);
  const zoom = signal(1);
  return (
    <View class="flex-1">
      <StripViewport pages={pages} initialPage={1} initialFraction={0.5} seek={seek()} hasPrevious hasNext
        item={{ id: "s:1", sourceId: "s", externalId: "1", title: "Strip", kind: "manga",
          coverUrl: "", authors: [], tags: [], updatedAt: 0 }}
        onPosition={p => status.set(`${p.page}:${p.fraction.toFixed(2)}:${p.last}`)}
        onMenu={() => menu.set(!menu())} onStep={step.set} onZoom={zoom.set}
        onReady={() => {}} onRead={() => {}} onPreviewMap={() => {}} />
      <Text>{status()}</Text>
      <Text>{`${step()}:${menu()}:${zoom()}`}</Text>
      <Button onPress={() => seek.set({ id: 1, progress: 0 })}>Start</Button>
      <Button onPress={() => seek.set({ id: 2, progress: 1 })}>End</Button>
    </View>
  );
});
