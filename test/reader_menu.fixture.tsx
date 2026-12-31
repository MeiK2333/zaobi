import { mount, signal, Storage, View } from "nsh";
import type { MangaPreferences, MediaItem } from "../src/core/types";
import { ReaderMenu } from "../src/readers/manga/ReaderMenu";

const item: MediaItem = {
  id: "book:42", sourceId: "book", externalId: "42", title: "Book", kind: "manga",
  coverUrl: "", authors: [], tags: [], updatedAt: 0,
};
const chapters = Array.from({ length: 200 }, (_, index) => ({
  id: `chapter:${index}`, mediaId: item.id, externalId: String(index), index, title: `Chapter ${index + 1}`,
}));
const pages = Array.from({ length: 11 }, (_, i) => ({ url: `asset:/page-${i}` }));

mount(() => {
  const settings = signal<MangaPreferences>({ mode: "webtoon", rtl: false, offset: false });
  const chapter = signal(179);
  let seeks = 0;
  return (
    <View class="flex-1 w-full">
      <ReaderMenu item={item} chapters={chapters} chapter={chapter()} page={5} pages={pages}
        progress={0.5} previewPage={p => Math.round(p * 10)} settings={settings()}
        onSettings={s => settings.set(s)} onDefault={() => void Storage.setItem("default", JSON.stringify(settings()))}
        onSeek={p => void Storage.setItem(`seek${++seeks}`, String(p))} onChapter={i => chapter.set(i)}
        onClose={() => {}} onHide={() => {}} onStep={delta => void Storage.setItem("step", String(delta))}
        zoomed={false} onResetZoom={() => {}} onPanel={open => void Storage.setItem("panel", String(open))} />
    </View>
  );
});
