import type { NovelBlock } from "../../core/types";

const MAX_CHARS = 3000;
const MAX_ITEMS = 30;
type Part = { index: number; text: string };

function splitText(text: string): string[] {
  const parts: string[] = [];
  while (text.length > MAX_CHARS) {
    const prefix = text.slice(0, MAX_CHARS);
    const boundary = Math.max(...["。", "！", "？", ".", "!", "?", "\n"].map(c => prefix.lastIndexOf(c)));
    let end = boundary >= 0 ? boundary + 1 : MAX_CHARS;
    if (/[\uD800-\uDBFF]/.test(prefix[end - 1])) end--;
    parts.push(text.slice(0, end));
    text = text.slice(end);
  }
  parts.push(text);
  return parts;
}

/** One chapter only. Commit complete batches so a retry never resends successful ones. */
export function chapterTranslation(blocks: NovelBlock[]) {
  const batches: Part[][] = [];
  const translated: string[] = [];
  let size = 0;
  blocks.forEach((block, index) => {
    if (block.type !== "text" || !block.text.trim()) return;
    for (const text of splitText(block.text)) {
      if (!text.trim()) continue;
      if (!batches.length || batches[batches.length - 1].length >= MAX_ITEMS || size + text.length > MAX_CHARS) {
        batches.push([]);
        size = 0;
      }
      batches[batches.length - 1].push({ index, text });
      size += text.length;
    }
  });
  let completed = 0;
  return {
    total: batches.length,
    get completed() { return completed; },
    translated,
    async next(translate: (texts: string[]) => Promise<string[]>) {
      const batch = batches[completed];
      const results = await translate(batch.map(part => part.text));
      batch.forEach(({ index }, i) => {
        translated[index] = (translated[index] ?? "") + results[i];
      });
      completed++;
    },
  };
}
