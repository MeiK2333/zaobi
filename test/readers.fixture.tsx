import { mount, signal, View } from "nsh";
import { IllustrationViewer } from "../src/readers/illustration/IllustrationViewer";
import { MangaReader } from "../src/readers/manga/MangaReader";
import { NovelReader } from "../src/readers/novel/NovelReader";
import type { Chapter, ImageAsset, MediaItem, NovelBlock } from "../src/core/types";
import demoIcon from "../assets/icon.png";
const iconUrl = demoIcon.url;

const SAMPLE_MANGA: MediaItem = {
  id: "mangadex:demo-1",
  sourceId: "mangadex",
  externalId: "demo-1",
  kind: "manga",
  title: "Demo Manga",
  coverUrl: iconUrl,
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
  {
    id: "mangadex:demo-1:ch2", mediaId: SAMPLE_MANGA.id, externalId: "ch2", index: 1,
    title: "Ch. 2", pageCount: 2,
  },
  {
    id: "mangadex:demo-1:ch3", mediaId: SAMPLE_MANGA.id, externalId: "ch3", index: 2,
    title: "Ch. 3", pageCount: 1,
  },
];

const SAMPLE_PAGES: ImageAsset[] = [
  { url: iconUrl, width: 800, height: 1200 },
  { url: iconUrl, width: 800, height: 1200 },
  { url: iconUrl, width: 1600, height: 1000 },
  { url: iconUrl, width: 800, height: 1200 },
];

const SAMPLE_ILLUST: MediaItem = {
  id: "danbooru:99",
  sourceId: "danbooru",
  externalId: "99",
  kind: "illustration",
  title: "Demo Illustration",
  coverUrl: iconUrl,
  authors: [{ id: "artist_a", name: "Artist A" }],
  tags: [{ id: "scenery", name: "scenery" }],
  updatedAt: 1700000000000,
};

const SAMPLE_IMAGES: ImageAsset[] = [
  { url: iconUrl, originalUrl: iconUrl },
  { url: iconUrl, originalUrl: iconUrl },
];

const SAMPLE_NOVEL: MediaItem = {
  id: "gutendex:1342",
  sourceId: "gutendex",
  externalId: "1342",
  kind: "novel",
  title: "Demo Novel",
  coverUrl: iconUrl,
  authors: [{ id: "austen", name: "Jane Austen" }],
  tags: [],
  updatedAt: 1700000000000,
};

const SAMPLE_NOVEL_CHAPTERS: Chapter[] = [
  {
    id: "gutendex:1342:ch1",
    mediaId: "gutendex:1342",
    externalId: "https://example.test/ch1.txt",
    index: 0,
    title: "Chapter I",
  },
];

const SAMPLE_NOVEL_BLOCKS: NovelBlock[] = [
  { type: "text", text: "It is a truth universally acknowledged." },
    { type: "image", url: iconUrl, caption: "Frontispiece" },
  { type: "text", text: "Second paragraph of the novel." },
];

function ReadersFixture() {
  const mode = signal<"manga" | "illustration" | "novel">("manga");
  let offline = true;
  return (
    <View class="flex-1 w-full bg-background">
      {mode() === "manga" ? (
        <MangaReader
          item={SAMPLE_MANGA}
          chapters={SAMPLE_CHAPTERS}
          initialChapterIndex={0}
          preloadedPages={SAMPLE_PAGES}
          loadPages={async ch => {
            if (ch.index === 2 && offline) { offline = false; throw new Error("Offline"); }
            return SAMPLE_PAGES.slice(0, ch.pageCount);
          }}
          onClose={() => mode.set("illustration")}
        />
      ) : mode() === "illustration" ? (
        <IllustrationViewer
          item={SAMPLE_ILLUST}
          images={SAMPLE_IMAGES}
          initialIndex={0}
          onClose={() => mode.set("novel")}
        />
      ) : (
        <NovelReader
          item={SAMPLE_NOVEL}
          chapters={SAMPLE_NOVEL_CHAPTERS}
          initialChapterIndex={0}
          preloadedBlocks={SAMPLE_NOVEL_BLOCKS}
          onClose={() => mode.set("manga")}
        />
      )}
    </View>
  );
}

mount(ReadersFixture);
