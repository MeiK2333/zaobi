import { mount, signal, Text, View } from "nsh";
import { NovelReader } from "../src/readers/novel/NovelReader";
import type { Chapter, MediaItem, NovelBlock } from "../src/core/types";

const item: MediaItem = {
  id: "novel:demo",
  sourceId: "demo",
  externalId: "demo",
  kind: "novel",
  title: "星海漫游指南",
  coverUrl: "asset:/icon.png",
  authors: [{ name: "作者" }],
  tags: [],
  updatedAt: 0,
};

const chapters: Chapter[] = [
  { id: "novel:demo:1", mediaId: item.id, externalId: "1", index: 0, title: "第一章 启程" },
  { id: "novel:demo:2", mediaId: item.id, externalId: "2", index: 1, title: "第二章 星门" },
  { id: "novel:demo:3", mediaId: item.id, externalId: "3", index: 2, title: "第三章 终局" },
];

const ch1Blocks: NovelBlock[] = Array.from({ length: 24 }, (_, i) => ({
  type: "text",
  text: `第一章第 ${i + 1} 段，星舰缓缓驶出船坞，在群星之间划出一道柔和的光迹。`,
}));

const ch2Blocks: NovelBlock[] = Array.from({ length: 24 }, (_, i) => ({
  type: "text",
  text: `第二章第 ${i + 1} 段，星门在前方展开，跃迁引擎开始充能，舰桥全员进入跃迁准备状态。`,
}));

const ch3Blocks: NovelBlock[] = [
  { type: "text", text: "第三章正文，旅途抵达彼岸。" },
];

function NovelReaderFixture() {
  const closed = signal(false);
  let ch3FailuresRemaining = 2;

  async function loadChapter(ch: Chapter): Promise<NovelBlock[]> {
    if (ch.index === 0) return ch1Blocks;
    if (ch.index === 1) return ch2Blocks;
    if (ch3FailuresRemaining > 0) {
      ch3FailuresRemaining--;
      throw new Error("Network offline");
    }
    return ch3Blocks;
  }

  return (
    <View class="flex-1 w-full bg-background">
      {closed() ? (
        <Text testID="reader-closed">Reader Closed</Text>
      ) : (
        <NovelReader
          item={item}
          chapters={chapters}
          initialChapterIndex={0}
          preloadedBlocks={ch1Blocks}
          loadChapter={loadChapter}
          onClose={() => closed.set(true)}
        />
      )}
    </View>
  );
}

mount(NovelReaderFixture);
