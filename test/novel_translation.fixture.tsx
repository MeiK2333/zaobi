import { mount, Storage } from "nsh";
import { NovelReader } from "../src/readers/novel/NovelReader";
import { registerSource } from "../src/sources/registry";
import type { MediaItem, NovelBlock } from "../src/core/types";

const item: MediaItem = {
  id: "book:1", sourceId: "book", externalId: "1", title: "Book", kind: "novel",
  coverUrl: "asset:/icon.png", authors: [], tags: [], updatedAt: 0,
};
const chapters = [0, 1].map(index => ({
  id: `chapter:${index}`, mediaId: item.id, externalId: String(index), index, title: `Chapter ${index}`,
}));
const blocks: NovelBlock[] = Array.from({ length: 31 }, (_, i) => ({ type: "text", text: `Paragraph ${i}` }));
registerSource({
  id: "book", name: "Book", kinds: ["novel"], browseTabs: ["latest"],
  async discover() { return { items: [item], hasNext: false }; },
  async search() { return { items: [], hasNext: false }; },
  async getDetail() { return { item, chapters }; },
  async getNovelContent() { return [{ type: "text", text: "Next chapter" }]; },
});

let calls = 0;
async function translate(texts: string[]) {
  const call = ++calls;
  await Storage.setItem(`call${call}`, texts[0]);
  await new Promise<void>(resolve => setTimeout(resolve, 250));
  if (call === 2) throw new Error("Rate limited");
  return texts.map(text => text === "Paragraph 1" ? "更长的段落。".repeat(32) : `译文 ${text}`);
}

mount(() => <NovelReader item={item} chapters={chapters} initialChapterIndex={0}
  preloadedBlocks={blocks} translate={translate} onClose={() => undefined} />);
