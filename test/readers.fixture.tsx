import { mount, signal, View } from "nsh";
import { IllustrationViewer } from "../src/readers/illustration/IllustrationViewer";
import { MangaReader } from "../src/readers/manga/MangaReader";
import type { Chapter, ImageAsset, MediaItem } from "../src/core/types";

const SAMPLE_MANGA: MediaItem = {
  id: "mangadex:demo-1",
  sourceId: "mangadex",
  externalId: "demo-1",
  kind: "manga",
  title: "Demo Manga",
  coverUrl: "asset:/icon.png",
  authors: [{ id: "a1", name: "Author A" }],
  tags: [{ id: "t1", name: "Adventure" }],
  updatedAt: 1700000000000,
};

const SAMPLE_CHAPTERS: Chapter[] = [
  {
    id: "mangadex:demo-1:ch1",
    mediaId: "mangadex:demo-1",
    externalId: "ch1",
    index: 0,
    title: "Ch. 1 — Pilot",
    pageCount: 4,
  },
];

const SAMPLE_PAGES: ImageAsset[] = [
  { url: "asset:/icon.png", width: 800, height: 1200 },
  { url: "asset:/icon.png", width: 800, height: 1200 },
  { url: "asset:/icon.png", width: 1600, height: 1000 },
  { url: "asset:/icon.png", width: 800, height: 1200 },
];

const SAMPLE_ILLUST: MediaItem = {
  id: "danbooru:99",
  sourceId: "danbooru",
  externalId: "99",
  kind: "illustration",
  title: "Demo Illustration",
  coverUrl: "asset:/icon.png",
  authors: [{ id: "artist_a", name: "Artist A" }],
  tags: [{ id: "scenery", name: "scenery" }],
  updatedAt: 1700000000000,
};

const SAMPLE_IMAGES: ImageAsset[] = [
  { url: "asset:/icon.png", originalUrl: "asset:/icon.png" },
  { url: "asset:/icon.png", originalUrl: "asset:/icon.png" },
];

function ReadersFixture() {
  const mode = signal<"manga" | "illustration">(
    (globalThis as unknown as { __READER_MODE__?: "manga" | "illustration" }).__READER_MODE__ ?? "manga",
  );
  return (
    <View class="flex-1 w-full bg-background">
      {mode() === "manga" ? (
        <MangaReader
          item={SAMPLE_MANGA}
          chapters={SAMPLE_CHAPTERS}
          initialChapterIndex={0}
          preloadedPages={SAMPLE_PAGES}
          onClose={() => mode.set("illustration")}
        />
      ) : (
        <IllustrationViewer
          item={SAMPLE_ILLUST}
          images={SAMPLE_IMAGES}
          initialIndex={0}
          onClose={() => mode.set("manga")}
        />
      )}
    </View>
  );
}

mount(ReadersFixture);
