import { expect, test } from "nsh/test";
import { Downloads } from "./src/core/bridge";
import {
  groupCompletedDownloadsByWork,
  illustrationTaskId,
  loadDetailSnapshot,
  loadOfflineNovelBlocks,
  removeMediaDownloads,
  saveDetailSnapshot,
} from "./src/core/downloads";
import { downloadTasks, refreshDownloadTasks } from "./src/core/store";
import type { Chapter, ImageAsset, MediaItem, NovelBlock } from "./src/core/types";

test("detail snapshot persists metadata, chapters, and illustration images for offline access", async () => {
  const mediaId = `test-snap:${Date.now()}`;
  const item: MediaItem = {
    id: mediaId,
    sourceId: "test-source",
    externalId: "snap-1",
    kind: "novel",
    title: "Offline Snapshot Novel",
    coverUrl: "https://example.test/cover.jpg",
    authors: [{ name: "Tester" }],
    tags: [{ name: "offline" }],
    updatedAt: Date.now(),
  };
  const chapters: Chapter[] = [
    { id: `${mediaId}:ch1`, mediaId, externalId: "ch1", index: 0, title: "Chapter 1" },
    { id: `${mediaId}:ch2`, mediaId, externalId: "ch2", index: 1, title: "Chapter 2" },
  ];
  const images: ImageAsset[] = [
    { url: "https://example.test/1.jpg", originalUrl: "https://example.test/1-orig.jpg" },
  ];

  await saveDetailSnapshot(item, chapters, images);
  const loaded = await loadDetailSnapshot(mediaId);
  expect(loaded).not.toBeNull();
  expect(loaded?.item?.title).toBe("Offline Snapshot Novel");
  expect(loaded?.chapters?.length).toBe(2);
  expect(loaded?.chapters?.[1]?.title).toBe("Chapter 2");
  expect(loaded?.images?.length).toBe(1);
});

test("novel download saves blocks, reports disk bytes, groups by work, and cleans up", async () => {
  const mediaId = `test-novel-dl:${Date.now()}`;
  const ch1Id = `${mediaId}:ch1`;
  const ch2Id = `${mediaId}:ch2`;
  const item: MediaItem = {
    id: mediaId,
    sourceId: "test-novel",
    externalId: "n1",
    kind: "novel",
    title: "Offline Book",
    coverUrl: "",
    authors: [],
    tags: [],
    updatedAt: Date.now(),
  };

  try {
    const blocks1: NovelBlock[] = [
      { type: "text", text: "First paragraph offline." },
      { type: "text", text: "Second paragraph offline." },
    ];
    const blocks2: NovelBlock[] = [{ type: "text", text: "Chapter two offline." }];

    await Downloads.upsertTasks([
      {
        id: ch1Id,
        mediaId,
        kind: "novel",
        title: "Offline Book · Ch 1",
        chapterId: ch1Id,
        chapterExternalId: "ch1",
        chapterIndex: 0,
        payloadJson: null,
      },
      {
        id: ch2Id,
        mediaId,
        kind: "novel",
        title: "Offline Book · Ch 2",
        chapterId: ch2Id,
        chapterExternalId: "ch2",
        chapterIndex: 1,
        payloadJson: null,
      },
    ]);

    const row1 = await Downloads.saveNovelContent({
      id: ch1Id,
      mediaId,
      title: "Offline Book · Ch 1",
      blocksJson: JSON.stringify(blocks1),
      referer: null,
    });
    const row2 = await Downloads.saveNovelContent({
      id: ch2Id,
      mediaId,
      title: "Offline Book · Ch 2",
      blocksJson: JSON.stringify(blocks2),
      referer: null,
    });
    expect(row1.status).toBe("completed");
    expect(row2.status).toBe("completed");
    expect(row1.byteSize > 0).toBe(true);

    const loaded = await loadOfflineNovelBlocks(ch1Id);
    expect(loaded?.length).toBe(2);
    expect(loaded?.[0]?.type === "text" ? loaded[0].text : "").toBe("First paragraph offline.");

    await refreshDownloadTasks();
    const groups = groupCompletedDownloadsByWork(
      downloadTasks().filter((t) => t.mediaId === mediaId),
      new Map([[mediaId, item]]),
    );
    expect(groups.length).toBe(1);
    expect(groups[0].completedCount).toBe(2);
    expect(groups[0].totalBytes).toBe(row1.byteSize + row2.byteSize);
    expect(groups[0].tasks[0].id).toBe(ch1Id);
    expect(groups[0].tasks[1].id).toBe(ch2Id);

    await removeMediaDownloads(mediaId);
    expect(await loadOfflineNovelBlocks(ch1Id)).toBeNull();
    expect(downloadTasks().some((t) => t.mediaId === mediaId)).toBe(false);
  } finally {
    await removeMediaDownloads(mediaId).catch(() => undefined);
  }
});

test("queued tasks support pause and resume transitions and stable illustration task IDs", async () => {
  const mediaId = `test-queue:${Date.now()}`;
  const taskId = illustrationTaskId(mediaId, 3);
  expect(taskId).toBe(`${mediaId}:img:3`);

  try {
    await Downloads.upsertTasks([
      {
        id: taskId,
        mediaId,
        kind: "illustration",
        title: "Art · #4",
        chapterId: taskId,
        chapterExternalId: "3",
        chapterIndex: 3,
        payloadJson: null,
      },
    ]);
    await Downloads.pause(taskId);
    let list = await Downloads.list();
    expect(list.find((r) => r.id === taskId)?.status).toBe("paused");

    await Downloads.resume(taskId);
    list = await Downloads.list();
    expect(list.find((r) => r.id === taskId)?.status).toBe("queued");
  } finally {
    await Downloads.remove(taskId).catch(() => undefined);
  }
});
