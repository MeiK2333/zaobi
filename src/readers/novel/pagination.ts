import type { NovelBlock } from "../../core/types";

export interface NovelAnchor {
  blockIndex: number;
  charOffset: number;
}

export type PageFragment =
  | {
      kind: "title";
      text: string;
      blockIndex: number;
      charOffset: number;
    }
  | {
      kind: "text";
      blockIndex: number;
      charStart: number;
      charEnd: number;
      text: string;
      isFirstSlice: boolean;
    }
  | {
      kind: "image";
      blockIndex: number;
      url: string;
      referer?: string;
      caption?: string;
      height: number;
    };

export interface PageColumn {
  fragments: PageFragment[];
  startAnchor: NovelAnchor;
  endAnchor: NovelAnchor;
}

export interface NovelPage {
  index: number;
  columns: PageColumn[];
  startAnchor: NovelAnchor;
  endAnchor: NovelAnchor;
}

export interface PaginationOptions {
  chapterTitle: string;
  blocks: NovelBlock[];
  translated?: (string | undefined)[];
  viewportWidth: number;
  viewportHeight: number;
  fontSize: number;
  lineHeightRatio: number;
  paragraphGap: number;
  horizontalPadding: number;
  firstLineIndent: boolean;
  singleColumn: boolean;
}

export interface PaginationResult {
  pages: NovelPage[];
  columnCount: 1 | 2;
  columnWidth: number;
  lineHeight: number;
}

export const NOVEL_HEADER_HEIGHT = 36;
export const NOVEL_FOOTER_HEIGHT = 36;
export const NOVEL_COLUMN_GAP = 72;
const WIDE_THRESHOLD = 820;
const MAX_SINGLE_COL_WIDTH = 768;
const MAX_DOUBLE_SPREAD_WIDTH = 1240;
const VERTICAL_PADDING = 24;
const IMAGE_CAPTION_HEIGHT = 24;
const IMAGE_BUTTON_HEIGHT = 36;

/** Conservative character width ratio relative to fontSize to prevent vertical overflow. */
function charWidthRatio(code: number): number {
  if (code === 0x3000) return 1.02; // Full-width space
  if (code === 0x20 || code === 0x09) return 0.34; // Space / tab
  // CJK Unified Ideographs, Hiragana, Katakana, Hangul, CJK punctuation, Fullwidth forms
  if (
    (code >= 0x2e80 && code <= 0x9fff) ||
    (code >= 0xac00 && code <= 0xd7af) ||
    (code >= 0xf900 && code <= 0xfaff) ||
    (code >= 0xfe30 && code <= 0xfe6f) ||
    (code >= 0xff00 && code <= 0xffef) ||
    code > 0xffff
  ) {
    return 1.03;
  }
  if ((code >= 0x41 && code <= 0x5a) || (code >= 0x30 && code <= 0x39)) {
    return 0.65; // Uppercase / digits
  }
  if (code >= 0x61 && code <= 0x7a) {
    return 0.56; // Lowercase
  }
  return 0.52;
}

function isLatinWordChar(code: number): boolean {
  return (
    (code >= 0x41 && code <= 0x5a) ||
    (code >= 0x61 && code <= 0x7a) ||
    (code >= 0x30 && code <= 0x39) ||
    code === 0x27 ||
    code === 0x2d
  );
}

interface WrappedLine {
  text: string;
  start: number;
  end: number;
}

/**
 * Split a paragraph into lines that fit within `maxWidth` points.
 * `indentPrefix` is applied only to the first line when measuring; returned `start`/`end`
 * are offsets into the original `rawText`.
 */
export function wrapParagraphLines(
  rawText: string,
  maxWidth: number,
  fontSize: number,
  indentFirstLine: boolean,
): WrappedLine[] {
  const safeMax = Math.max(fontSize * 4, maxWidth * 0.94);
  const lines: WrappedLine[] = [];
  const len = rawText.length;
  if (len === 0) return lines;

  let cursor = 0;
  let isFirstLine = true;

  while (cursor < len) {
    if (rawText[cursor] === "\n") {
      cursor++;
      continue;
    }

    const prefix =
      isFirstLine &&
      indentFirstLine &&
      !/^[\s\u3000]/.test(rawText.slice(cursor)) &&
      /[\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff]/.test(rawText)
        ? "\u3000\u3000"
        : "";
    let width = prefix ? 2.04 * fontSize : 0;
    const lineStart = cursor;
    let lastBreak = -1;
    let i = cursor;

    while (i < len) {
      const ch = rawText[i];
      if (ch === "\n") break;
      const code = rawText.codePointAt(i)!;
      const step = code > 0xffff ? 2 : 1;
      const w = charWidthRatio(code) * fontSize;

      if (width + w > safeMax && i > lineStart) {
        break;
      }

      width += w;
      if (ch === " " || ch === "\t") {
        lastBreak = i + step;
      } else if (!isLatinWordChar(code)) {
        // CJK or punctuation can break cleanly after this char.
        lastBreak = i + step;
      }
      i += step;
    }

    let lineEnd = i;
    // Avoid splitting an English word mid-word when there was an earlier break opportunity.
    if (
      lineEnd < len &&
      rawText[lineEnd] !== "\n" &&
      isLatinWordChar(rawText.codePointAt(lineEnd)!) &&
      lastBreak > lineStart &&
      lastBreak > lineStart + Math.floor((lineEnd - lineStart) * 0.35)
    ) {
      lineEnd = lastBreak;
    }

    if (lineEnd === lineStart) {
      const code = rawText.codePointAt(lineStart)!;
      lineEnd = lineStart + (code > 0xffff ? 2 : 1);
    }

    const slice = rawText.slice(lineStart, lineEnd);
    lines.push({
      text: prefix + slice,
      start: lineStart,
      end: lineEnd,
    });

    cursor = lineEnd;
    if (cursor < len && rawText[cursor] === "\n") {
      cursor++;
    }
    isFirstLine = false;
  }

  return lines;
}

export function paginateChapter(options: PaginationOptions): PaginationResult {
  const {
    chapterTitle,
    blocks,
    translated,
    viewportWidth,
    viewportHeight,
    fontSize,
    lineHeightRatio,
    paragraphGap,
    horizontalPadding,
    firstLineIndent,
    singleColumn,
  } = options;

  const width = Math.max(240, viewportWidth || 390);
  const height = Math.max(240, viewportHeight || 700);
  const columnCount: 1 | 2 = !singleColumn && width >= WIDE_THRESHOLD ? 2 : 1;

  const spreadWidth =
    columnCount === 2
      ? Math.min(width, MAX_DOUBLE_SPREAD_WIDTH)
      : Math.min(width, MAX_SINGLE_COL_WIDTH);

  const columnWidth =
    columnCount === 2
      ? Math.max(180, Math.floor((spreadWidth - horizontalPadding * 2 - NOVEL_COLUMN_GAP) / 2))
      : Math.max(180, Math.floor(spreadWidth - horizontalPadding * 2));

  const contentHeight = Math.max(
    120,
    height - NOVEL_HEADER_HEIGHT - NOVEL_FOOTER_HEIGHT - VERTICAL_PADDING,
  );
  const lineHeight = Math.max(fontSize + 4, Math.round(fontSize * lineHeightRatio));

  const columns: PageColumn[] = [];
  let currentFragments: PageFragment[] = [];
  let usedHeight = 0;

  function flushColumn() {
    if (currentFragments.length === 0) return;
    const first = currentFragments[0];
    const last = currentFragments[currentFragments.length - 1];
    const startAnchor: NovelAnchor =
      first.kind === "text"
        ? { blockIndex: first.blockIndex, charOffset: first.charStart }
        : { blockIndex: first.blockIndex, charOffset: 0 };
    const endAnchor: NovelAnchor =
      last.kind === "text"
        ? { blockIndex: last.blockIndex, charOffset: last.charEnd }
        : { blockIndex: last.blockIndex, charOffset: 0 };
    columns.push({
      fragments: currentFragments,
      startAnchor,
      endAnchor,
    });
    currentFragments = [];
    usedHeight = 0;
  }

  // Chapter title at top of first column.
  if (chapterTitle.trim()) {
    const titleFontSize = Math.max(fontSize + 4, 22);
    const titleLineHeight = Math.round(titleFontSize * 1.35);
    const titleLines = wrapParagraphLines(chapterTitle.trim(), columnWidth, titleFontSize, false);
    const titleHeight = Math.max(1, titleLines.length) * titleLineHeight + paragraphGap;
    currentFragments.push({
      kind: "title",
      text: chapterTitle.trim(),
      blockIndex: 0,
      charOffset: 0,
    });
    usedHeight += titleHeight;
  }

  for (let blockIndex = 0; blockIndex < blocks.length; blockIndex++) {
    const block = blocks[blockIndex];

    if (block.type === "image") {
      const maxImgHeight = Math.min(288, Math.max(120, contentHeight - IMAGE_CAPTION_HEIGHT - IMAGE_BUTTON_HEIGHT - 16));
      const imgHeight =
        block.width && block.height && block.width > 0
          ? Math.min(maxImgHeight, Math.max(100, Math.round((columnWidth * block.height) / block.width)))
          : Math.min(maxImgHeight, 220);
      const totalImageBlockHeight =
        imgHeight + (block.caption ? IMAGE_CAPTION_HEIGHT : 0) + IMAGE_BUTTON_HEIGHT + 16;

      if (usedHeight > 0 && usedHeight + totalImageBlockHeight > contentHeight) {
        flushColumn();
      }
      currentFragments.push({
        kind: "image",
        blockIndex,
        url: block.url,
        referer: block.referer,
        caption: block.caption,
        height: imgHeight,
      });
      usedHeight += totalImageBlockHeight + paragraphGap;
      if (usedHeight >= contentHeight) {
        flushColumn();
      }
      continue;
    }

    const displayText = (translated?.[blockIndex] ?? block.text).trim();
    if (!displayText) continue;

    const lines = wrapParagraphLines(displayText, columnWidth, fontSize, firstLineIndent);
    let lineCursor = 0;
    let firstSlice = true;

    while (lineCursor < lines.length) {
      const remainingHeight = contentHeight - usedHeight;
      const linesFit = Math.floor(remainingHeight / lineHeight);
      if (linesFit <= 0) {
        if (currentFragments.length > 0) {
          flushColumn();
          continue;
        }
      }

      const take = Math.max(1, Math.min(lines.length - lineCursor, Math.max(1, linesFit)));
      const sliceLines = lines.slice(lineCursor, lineCursor + take);
      const charStart = sliceLines[0].start;
      const charEnd = sliceLines[sliceLines.length - 1].end;

      // Join lines without forcing artificial breaks inside CJK; keep newlines only if paragraph had them.
      const sliceText = sliceLines
        .map((line, idx) => (idx === 0 ? line.text : line.text))
        .join("");

      currentFragments.push({
        kind: "text",
        blockIndex,
        charStart,
        charEnd,
        text: sliceText,
        isFirstSlice: firstSlice,
      });

      const isParagraphEnd = lineCursor + take >= lines.length;
      usedHeight += take * lineHeight + (isParagraphEnd ? paragraphGap : 0);
      lineCursor += take;
      firstSlice = false;

      if (!isParagraphEnd || usedHeight + lineHeight > contentHeight) {
        flushColumn();
      }
    }
  }

  flushColumn();

  // Guarantee at least one page even for an empty chapter.
  if (columns.length === 0) {
    columns.push({
      fragments: chapterTitle.trim()
        ? [{ kind: "title", text: chapterTitle.trim(), blockIndex: 0, charOffset: 0 }]
        : [],
      startAnchor: { blockIndex: 0, charOffset: 0 },
      endAnchor: { blockIndex: 0, charOffset: 0 },
    });
  }

  const pages: NovelPage[] = [];
  for (let i = 0; i < columns.length; i += columnCount) {
    const group = columns.slice(i, i + columnCount);
    pages.push({
      index: pages.length,
      columns: group,
      startAnchor: group[0].startAnchor,
      endAnchor: group[group.length - 1].endAnchor,
    });
  }

  return { pages, columnCount, columnWidth, lineHeight };
}

/** Find the page index containing (or closest before) the given paragraph/character anchor. */
export function findPageForAnchor(pages: NovelPage[], anchor: NovelAnchor): number {
  if (pages.length <= 1) return 0;
  let best = 0;
  for (let i = 0; i < pages.length; i++) {
    const { startAnchor, endAnchor } = pages[i];
    const afterStart =
      anchor.blockIndex > startAnchor.blockIndex ||
      (anchor.blockIndex === startAnchor.blockIndex && anchor.charOffset >= startAnchor.charOffset);
    // `endAnchor.charOffset` is an exclusive character end for text fragments (0 for non-text blocks).
    const beforeEnd =
      anchor.blockIndex < endAnchor.blockIndex ||
      (anchor.blockIndex === endAnchor.blockIndex &&
        (endAnchor.charOffset === 0
          ? anchor.charOffset <= 0
          : anchor.charOffset < endAnchor.charOffset));
    if (afterStart && beforeEnd) return i;
    if (afterStart) best = i;
  }
  return best;
}
