import type { Chapter, MediaItem, MediaKind, NamedRef, NovelBlock } from "../../core/types";
import {
  ADULT_CONTENT_CONFIRMATION,
  DEFAULT_USER_AGENT,
  NOVEL_CONTENT_EMPTY,
  httpStatusError,
  nativeHttpTransport,
  type BrowseTab,
  type HttpTransport,
  type MediaDetailResult,
  type PageResult,
  type SearchOrder,
  type SourceAdapter,
} from "../types";

const SITE_BASE = "https://archiveofourown.org";
const SEARCH_URL = `${SITE_BASE}/works/search`;
const MAX_CHAPTER_INDEX_PAGES = 50;

const AO3_HEADERS: Record<string, string> = {
  "User-Agent": DEFAULT_USER_AGENT,
  Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
  "Accept-Language": "en-US,en;q=0.9",
};

/** AO3 serves public work pages behind an explicit adult-content confirmation. */
export const AO3_ADULT_CONTENT = ADULT_CONTENT_CONFIRMATION;

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  hellip: "…",
  mdash: "—",
  ndash: "–",
  ldquo: "“",
  rdquo: "”",
  lsquo: "‘",
  rsquo: "’",
  sbquo: "‚",
  bdquo: "„",
  laquo: "«",
  raquo: "»",
  lsaquo: "‹",
  rsaquo: "›",
  middot: "·",
  bull: "•",
  copy: "©",
  reg: "®",
  trade: "™",
  times: "×",
  divide: "÷",
  plusmn: "±",
  deg: "°",
  micro: "µ",
  para: "¶",
  sect: "§",
  euro: "€",
  pound: "£",
  yen: "¥",
  cent: "¢",
  iexcl: "¡",
  iquest: "¿",
  frac12: "½",
  frac14: "¼",
  frac34: "¾",
  sup1: "¹",
  sup2: "²",
  sup3: "³",
  szlig: "ß",
  aacute: "á",
  Aacute: "Á",
  agrave: "à",
  Agrave: "À",
  acirc: "â",
  Acirc: "Â",
  auml: "ä",
  Auml: "Ä",
  atilde: "ã",
  Atilde: "Ã",
  aring: "å",
  Aring: "Å",
  aelig: "æ",
  AElig: "Æ",
  ccedil: "ç",
  Ccedil: "Ç",
  eacute: "é",
  Eacute: "É",
  egrave: "è",
  Egrave: "È",
  ecirc: "ê",
  Ecirc: "Ê",
  euml: "ë",
  Euml: "Ë",
  iacute: "í",
  Iacute: "Í",
  igrave: "ì",
  Igrave: "Ì",
  icirc: "î",
  Icirc: "Î",
  iuml: "ï",
  Iuml: "Ï",
  ntilde: "ñ",
  Ntilde: "Ñ",
  oacute: "ó",
  Oacute: "Ó",
  ograve: "ò",
  Ograve: "Ò",
  ocirc: "ô",
  Ocirc: "Ô",
  otilde: "õ",
  Otilde: "Õ",
  ouml: "ö",
  Ouml: "Ö",
  oslash: "ø",
  Oslash: "Ø",
  uacute: "ú",
  Uacute: "Ú",
  ugrave: "ù",
  Ugrave: "Ù",
  ucirc: "û",
  Ucirc: "Û",
  uuml: "ü",
  Uuml: "Ü",
  yacute: "ý",
  Yacute: "Ý",
  yuml: "ÿ",
  zwnj: "\u200c",
  zwj: "\u200d",
  lrm: "\u200e",
  rlm: "\u200f",
  ensp: "\u2002",
  emsp: "\u2003",
  thinsp: "\u2009",
  larr: "←",
  uarr: "↑",
  rarr: "→",
  darr: "↓",
  harr: "↔",
  prime: "′",
  Prime: "″",
  dagger: "†",
  Dagger: "‡",
  permil: "‰",
  fnof: "ƒ",
  circ: "ˆ",
  tilde: "˜",
  minus: "−",
  lowast: "∗",
  radic: "√",
  infin: "∞",
  ne: "≠",
  le: "≤",
  ge: "≥",
  sub: "⊂",
  sup: "⊃",
  nsub: "⊄",
  sube: "⊆",
  supe: "⊇",
  oplus: "⊕",
  otimes: "⊗",
  perp: "⊥",
  sdot: "⋅",
  loz: "◊",
  spades: "♠",
  clubs: "♣",
  hearts: "♥",
  diams: "♦",
  oelig: "œ",
  OElig: "Œ",
  scaron: "š",
  Scaron: "Š",
};

const MONTHS: Record<string, number> = {
  jan: 0,
  january: 0,
  feb: 1,
  february: 1,
  mar: 2,
  march: 2,
  apr: 3,
  april: 3,
  may: 4,
  jun: 5,
  june: 5,
  jul: 6,
  july: 6,
  aug: 7,
  august: 7,
  sep: 8,
  sept: 8,
  september: 8,
  oct: 9,
  october: 9,
  nov: 10,
  november: 10,
  dec: 11,
  december: 11,
};

const TAG_GROUP_ORDER = [
  "fandom",
  "rating",
  "warning",
  "freeform",
  "relationship",
  "character",
  "category",
] as const;

const BROWSE_SORTS: Record<string, { column: string; direction: string }> = {
  latest: { column: "created_at", direction: "desc" },
  updated: { column: "revised_at", direction: "desc" },
  popular: { column: "kudos_count", direction: "desc" },
};

const SEARCH_SORTS: Partial<Record<SearchOrder, { column: string; direction: string }>> = {
  latest: { column: "created_at", direction: "desc" },
  oldest: { column: "created_at", direction: "asc" },
  updated: { column: "revised_at", direction: "desc" },
  popular: { column: "kudos_count", direction: "desc" },
  views: { column: "hits", direction: "desc" },
  favorites: { column: "bookmarks_count", direction: "desc" },
  length: { column: "word_count", direction: "desc" },
};

const AO3_BROWSE_TABS: readonly BrowseTab[] = ["latest", "updated", "popular"];
const AO3_SEARCH_ORDERS: readonly SearchOrder[] = [
  "relevance",
  "latest",
  "updated",
  "oldest",
  "popular",
  "views",
  "favorites",
  "length",
];

interface ExtractedElement {
  start: number;
  end: number;
  inner: string;
  tag: string;
}

interface ScannedAnchor {
  href?: string;
  rel?: string;
  className?: string;
  inner: string;
}

interface ChapterProgress {
  current?: number;
  total?: number;
}

function decodeHtmlEntities(raw: string): string {
  return raw
    .replace(/&#x([0-9a-f]+);/gi, (match, hex: string) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : match;
    })
    .replace(/&#(\d+);/g, (match, decimal: string) => {
      const code = Number.parseInt(decimal, 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : match;
    })
    .replace(/&([a-z][a-z0-9]+);/gi, (match, name: string) => {
      return NAMED_ENTITIES[name.toLowerCase()] ?? NAMED_ENTITIES[name] ?? match;
    });
}

function cleanText(raw: string): string {
  return decodeHtmlEntities(
    raw
      .replace(/<!--[\s\S]*?-->/g, " ")
      .replace(/<br\s*\/?>/gi, " ")
      .replace(/<[^>]*>/g, " "),
  )
    .replace(/\u00a0/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Keep inline text contiguous (for chapter headings such as `Chapter 1: Title`). */
function cleanInlineText(raw: string): string {
  return decodeHtmlEntities(raw.replace(/<!--[\s\S]*?-->/g, "").replace(/<[^>]*>/g, ""))
    .replace(/\u00a0/g, " ")
    .replace(/\s+/g, " ")
    .replace(/\s+:/g, ":")
    .trim();
}

function extractAttr(tag: string, name: string): string | undefined {
  const doubleQuoted = tag.match(new RegExp(`\\b${name}\\s*=\\s*"([^"]*)"`, "i"));
  if (doubleQuoted?.[1] !== undefined) return decodeHtmlEntities(doubleQuoted[1]);
  const singleQuoted = tag.match(new RegExp(`\\b${name}\\s*=\\s*'([^']*)'`, "i"));
  if (singleQuoted?.[1] !== undefined) return decodeHtmlEntities(singleQuoted[1]);
  return undefined;
}

function classTokens(value: string | undefined): Set<string> {
  return new Set((value ?? "").split(/\s+/).filter(Boolean));
}

function extractBalancedElement(
  html: string,
  startIndex: number,
  tagName: string,
): ExtractedElement | undefined {
  const openingEnd = html.indexOf(">", startIndex);
  if (openingEnd < 0) return undefined;
  const tagPattern = new RegExp(`<\\/?${tagName}\\b[^>]*>`, "gi");
  tagPattern.lastIndex = startIndex;
  let depth = 0;
  let match: RegExpExecArray | null;

  while ((match = tagPattern.exec(html)) !== null) {
    if (match.index < startIndex) continue;
    if (match[0].startsWith("</")) {
      if (depth === 0) return undefined;
      depth -= 1;
      if (depth === 0) {
        return {
          start: startIndex,
          end: match.index + match[0].length,
          inner: html.slice(openingEnd + 1, match.index),
          tag: html.slice(startIndex, openingEnd + 1),
        };
      }
    } else {
      depth += 1;
    }
  }
  return undefined;
}

function elementsByClass(
  html: string,
  tagName: string,
  requiredClasses: readonly string[],
  options: { fromIndex?: number; excludeClasses?: readonly string[] } = {},
): ExtractedElement[] {
  const found: ExtractedElement[] = [];
  const pattern = new RegExp(`<${tagName}\\b[^>]*>`, "gi");
  pattern.lastIndex = options.fromIndex ?? 0;
  const excluded = options.excludeClasses ?? [];
  let match: RegExpExecArray | null;

  while ((match = pattern.exec(html)) !== null) {
    const classes = classTokens(extractAttr(match[0], "class"));
    const matches = requiredClasses.every((name) => classes.has(name));
    const isExcluded = excluded.some((name) => classes.has(name));
    if (!matches || isExcluded) continue;
    const element = extractBalancedElement(html, match.index, tagName);
    if (!element) continue;
    found.push(element);
    pattern.lastIndex = element.end;
  }
  return found;
}

function elementByClass(
  html: string,
  tagName: string,
  requiredClasses: readonly string[],
  options: { fromIndex?: number; excludeClasses?: readonly string[] } = {},
): ExtractedElement | undefined {
  return elementsByClass(html, tagName, requiredClasses, options)[0];
}

function elementsById(html: string, tagName: string, id: string): ExtractedElement[] {
  const found: ExtractedElement[] = [];
  const pattern = new RegExp(`<${tagName}\\b[^>]*>`, "gi");
  let match: RegExpExecArray | null;

  while ((match = pattern.exec(html)) !== null) {
    if (extractAttr(match[0], "id") !== id) continue;
    const element = extractBalancedElement(html, match.index, tagName);
    if (!element) continue;
    found.push(element);
    pattern.lastIndex = element.end;
  }
  return found;
}

function elementById(html: string, tagName: string, id: string): ExtractedElement | undefined {
  return elementsById(html, tagName, id)[0];
}

function scanAnchors(fragment: string): ScannedAnchor[] {
  const anchors: ScannedAnchor[] = [];
  const opening = /<a\b[^>]*>/gi;
  let match: RegExpExecArray | null;

  while ((match = opening.exec(fragment)) !== null) {
    const close = fragment.indexOf("</a>", match.index + match[0].length);
    if (close < 0) break;
    anchors.push({
      href: extractAttr(match[0], "href"),
      rel: extractAttr(match[0], "rel"),
      className: extractAttr(match[0], "class"),
      inner: fragment.slice(match.index + match[0].length, close),
    });
    opening.lastIndex = close + 4;
  }
  return anchors;
}

function addNamedRef(target: NamedRef[], candidate: NamedRef): void {
  if (!candidate.name) return;
  if (target.some((entry) => entry.name === candidate.name && entry.id === candidate.id)) return;
  target.push(candidate);
}

function parseTagsFromFragment(fragment: string): NamedRef[] {
  const tags: NamedRef[] = [];
  for (const anchor of scanAnchors(fragment)) {
    if (!classTokens(anchor.className).has("tag")) continue;
    const name = cleanText(anchor.inner);
    if (!name) continue;
    const id = anchor.href?.trim();
    addNamedRef(tags, id ? { id, name } : { name });
  }
  return tags;
}

function ao3Path(raw: string): string {
  let path = raw.trim();
  const absolute = path.match(/^https?:\/\/[^/]+(\/.*)?$/i);
  if (absolute) path = absolute[1] ?? "";
  return path.split(/[?#]/, 1)[0];
}

function authorWorksPathFromHref(href: string | undefined): string | undefined {
  if (!href) return undefined;
  const path = ao3Path(href);
  if (!path.startsWith("/users/")) return undefined;
  const withoutTrailingSlash = path.replace(/\/+$/, "");
  return withoutTrailingSlash.endsWith("/works")
    ? withoutTrailingSlash
    : `${withoutTrailingSlash}/works`;
}

function parseAuthorsFromFragment(fragment: string): NamedRef[] {
  const authors: NamedRef[] = [];
  for (const anchor of scanAnchors(fragment)) {
    const relTokens = new Set((anchor.rel ?? "").split(/\s+/).filter(Boolean));
    if (!relTokens.has("author")) continue;
    const name = cleanText(anchor.inner);
    if (!name) continue;
    const id = authorWorksPathFromHref(anchor.href);
    addNamedRef(authors, id ? { id, name } : { name });
  }
  return authors;
}

function authorFallbackFromHeading(fragment: string, title?: string): NamedRef[] {
  let text = cleanText(fragment);
  if (title) {
    const titleIndex = text.indexOf(title);
    if (titleIndex >= 0) text = text.slice(titleIndex + title.length);
  }
  text = text.replace(/^\s*by\s+/i, "").trim();
  return text ? [{ name: text }] : [];
}

function parseDate(raw: string | undefined, now = Date.now()): number {
  const text = raw?.trim();
  if (!text) return now;

  const iso = text.match(/(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (iso) {
    const value = Date.UTC(
      Number.parseInt(iso[1], 10),
      Number.parseInt(iso[2], 10) - 1,
      Number.parseInt(iso[3], 10),
    );
    return Number.isFinite(value) ? value : now;
  }

  const dayMonthYear = text.match(/(\d{1,2})\s+([A-Za-z]{3,9})\s+(\d{4})/);
  if (!dayMonthYear) return now;
  const month = MONTHS[dayMonthYear[2].toLowerCase()];
  if (month === undefined) return now;
  const value = Date.UTC(
    Number.parseInt(dayMonthYear[3], 10),
    month,
    Number.parseInt(dayMonthYear[1], 10),
  );
  return Number.isFinite(value) ? value : now;
}

function parseChapterProgress(raw: string | undefined): ChapterProgress {
  if (!raw) return {};
  const match = raw.match(/(\d+)\s*\/\s*(\d+|\?)/);
  if (!match) return {};
  const current = Number.parseInt(match[1], 10);
  const total = match[2] === "?" ? undefined : Number.parseInt(match[2], 10);
  return {
    current: Number.isFinite(current) ? current : undefined,
    total: total !== undefined && Number.isFinite(total) ? total : undefined,
  };
}

function statusFromProgress(progress: ChapterProgress): MediaItem["status"] {
  if (progress.current === undefined) return "unknown";
  if (progress.total === undefined) return "ongoing";
  return progress.current >= progress.total ? "completed" : "ongoing";
}

function isAdultConfirmation(html: string): boolean {
  if (/id="workskin"/i.test(html)) return false;
  return (
    /This work could have adult content/i.test(html) ||
    (/Adult Content Warning/i.test(html) && /view_adult=true/i.test(html))
  );
}

/** AO3 continues past its adult-content warning through this query parameter. */
function adultViewUrl(url: string, confirmed: boolean): string {
  if (!confirmed || /[?&]view_adult=/.test(url)) return url;
  return `${url}${url.includes("?") ? "&" : "?"}view_adult=true`;
}

function adultContentError(): Error {
  const error = new Error("AO3 requires adult content confirmation for this work.") as Error & {
    code: string;
  };
  error.code = AO3_ADULT_CONTENT;
  return error;
}

function emptyContentError(): Error {
  const error = new Error(NOVEL_CONTENT_EMPTY) as Error & { code: string };
  error.code = NOVEL_CONTENT_EMPTY;
  return error;
}

function pageNumber(cursor?: string): number {
  if (!cursor) return 1;
  const parsed = Number.parseInt(cursor, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 1;
}

function nextPageHref(html: string): string | undefined {
  const blocks = [
    ...elementsByClass(html, "ol", ["pagination"]),
    ...elementsByClass(html, "ul", ["pagination"]),
  ].sort((left, right) => left.start - right.start);

  for (const block of blocks) {
    const nextItem = elementByClass(block.inner, "li", ["next"]);
    if (nextItem) {
      const anchor = scanAnchors(nextItem.inner).find((entry) => entry.href);
      if (anchor?.href) return anchor.href;
    }
    const relNext = scanAnchors(block.inner).find((anchor) =>
      (anchor.rel ?? "").split(/\s+/).includes("next"),
    );
    if (relNext?.href) return relNext.href;
  }

  const globalRelNext = scanAnchors(html).find((anchor) =>
    (anchor.rel ?? "").split(/\s+/).includes("next"),
  );
  return globalRelNext?.href;
}

function makeChapter(
  mediaId: string,
  workId: string,
  chapterId: string | undefined,
  index: number,
  title: string,
): Chapter {
  const externalId = chapterId ? `${workId}/${chapterId}` : workId;
  return {
    id: `${mediaId}:${externalId}`,
    mediaId,
    externalId,
    index,
    title: title || `Chapter ${index + 1}`,
  };
}

function parseSelectedChapters(html: string, mediaId: string, workId: string): Chapter[] {
  const select = html.match(
    /<select\b[^>]*(?:id|name)="selected_id"[^>]*>([\s\S]*?)<\/select>/i,
  )?.[1];
  if (!select) return [];

  const chapters: Chapter[] = [];
  const seen = new Set<string>();
  for (const match of select.matchAll(
    /<option\b[^>]*\bvalue="(\d+)"[^>]*>([\s\S]*?)<\/option>/gi,
  )) {
    const chapterId = match[1];
    if (seen.has(chapterId)) continue;
    const title = cleanText(match[2]);
    seen.add(chapterId);
    chapters.push(makeChapter(mediaId, workId, chapterId, chapters.length, title));
  }
  return chapters;
}

function chapterTitleFromElement(inner: string): string | undefined {
  const titleElement = elementByClass(inner, "h3", ["title"]);
  if (!titleElement) return undefined;
  const title = cleanInlineText(titleElement.inner);
  return title || undefined;
}

function chapterIdFromElement(inner: string): string | undefined {
  const titleElement = elementByClass(inner, "h3", ["title"]);
  if (!titleElement) return undefined;
  for (const anchor of scanAnchors(titleElement.inner)) {
    const match = anchor.href?.match(/\/works\/\d+\/chapters\/(\d+)/);
    if (match) return match[1];
  }
  return undefined;
}

function parseInitialChapters(
  html: string,
  mediaId: string,
  workId: string,
  workTitle: string,
): Chapter[] {
  const selected = parseSelectedChapters(html, mediaId, workId);
  if (selected.length > 0) return selected;

  const chaptersRegion = elementById(html, "div", "chapters");
  const chapterElement = elementByClass(
    chaptersRegion?.inner ?? html,
    "div",
    ["chapter"],
    { excludeClasses: ["preface"] },
  );
  if (chapterElement) {
    const chapterId = chapterIdFromElement(chapterElement.inner);
    if (chapterId) {
      return [
        makeChapter(
          mediaId,
          workId,
          chapterId,
          0,
          chapterTitleFromElement(chapterElement.inner) ?? workTitle,
        ),
      ];
    }
    return [makeChapter(mediaId, workId, undefined, 0, workTitle)];
  }

  if (chaptersRegion) {
    return [makeChapter(mediaId, workId, undefined, 0, workTitle)];
  }
  return [];
}

function parseGroupedDetailTags(html: string): NamedRef[] {
  const tags: NamedRef[] = [];
  for (const group of TAG_GROUP_ORDER) {
    for (const groupElement of elementsByClass(html, "dd", [group])) {
      for (const tag of parseTagsFromFragment(groupElement.inner)) {
        addNamedRef(tags, tag);
      }
    }
  }
  return tags;
}

function parseWorkCard(segment: string, workId: string, now: number): MediaItem | undefined {
  const headingElement = elementByClass(segment, "h4", ["heading"]);
  if (!headingElement) return undefined;
  const headingAnchors = scanAnchors(headingElement.inner);
  const titleAnchor =
    headingAnchors.find((anchor) => {
      const workMatch = anchor.href?.match(/\/works\/(\d+)/);
      return workMatch?.[1] === workId;
    }) ?? headingAnchors.find((anchor) => /\/works\/\d+/.test(anchor.href ?? ""));
  if (!titleAnchor) return undefined;
  const title = cleanText(titleAnchor.inner);
  if (!title) return undefined;

  let authors = parseAuthorsFromFragment(headingElement.inner);
  if (authors.length === 0) {
    authors = authorFallbackFromHeading(headingElement.inner, title);
  }

  const tags: NamedRef[] = [];
  const fandoms = elementByClass(segment, "h5", ["fandoms"]);
  if (fandoms) {
    for (const tag of parseTagsFromFragment(fandoms.inner)) addNamedRef(tags, tag);
  }
  const tagList = elementByClass(segment, "ul", ["tags"]);
  if (tagList) {
    for (const tag of parseTagsFromFragment(tagList.inner)) addNamedRef(tags, tag);
  }

  const summaryElement = elementByClass(segment, "blockquote", ["summary"]);
  const summary = summaryElement ? cleanText(summaryElement.inner) : "";
  const requiredTags = elementByClass(segment, "ul", ["required-tags"])?.inner ?? "";
  const progress = parseChapterProgress(
    cleanText(elementByClass(segment, "dd", ["chapters"])?.inner ?? ""),
  );

  let status: MediaItem["status"] = "unknown";
  if (/Work in Progress/i.test(requiredTags) || /class="[^"]*\bcomplete-no\b/i.test(requiredTags)) {
    status = "ongoing";
  } else if (
    /Complete Work/i.test(requiredTags) ||
    /class="[^"]*\bcomplete-yes\b/i.test(requiredTags)
  ) {
    status = "completed";
  } else {
    status = statusFromProgress(progress);
  }

  const datetime = elementByClass(segment, "p", ["datetime"]);
  const updatedAt = parseDate(datetime ? cleanText(datetime.inner) : undefined, now);

  return {
    id: `ao3:${workId}`,
    sourceId: "ao3",
    externalId: workId,
    kind: "novel",
    title,
    coverUrl: "",
    authors,
    tags,
    summary: summary || undefined,
    status,
    updatedAt,
  };
}

/** Parse the work cards shared by search, discovery, author, and tag result pages. */
export function parseAo3ListHtml(html: string, now = Date.now()): MediaItem[] {
  const items: MediaItem[] = [];
  const seen = new Set<string>();
  const workLists = elementsByClass(html, "ol", ["work", "index"]);

  for (const list of workLists) {
    const starts = [...list.inner.matchAll(/<li\b[^>]*\bid="work_(\d+)"[^>]*>/gi)];
    for (let index = 0; index < starts.length; index += 1) {
      const start = starts[index];
      const startIndex = start.index ?? 0;
      const endIndex =
        index + 1 < starts.length ? (starts[index + 1].index ?? list.inner.length) : list.inner.length;
      const workId = start[1];
      if (seen.has(workId)) continue;
      seen.add(workId);
      const item = parseWorkCard(list.inner.slice(startIndex, endIndex), workId, now);
      if (item) items.push(item);
    }
  }
  return items;
}

export interface ParsedAo3Detail {
  item: MediaItem;
  chapters: Chapter[];
  /** How many chapters AO3 reports on the work page; `undefined` when the count is open-ended. */
  chapterCount?: number;
}

/** Parse the work metadata, summary, tags, and first-pass chapter list from a work page. */
export function parseAo3DetailHtml(
  html: string,
  externalId: string,
  now = Date.now(),
): ParsedAo3Detail {
  const workId = externalId.trim();
  const mediaId = `ao3:${workId}`;
  const workskin = elementById(html, "div", "workskin");
  const workskinStart = workskin?.start ?? 0;
  const preface =
    elementByClass(html, "div", ["preface"], {
      fromIndex: workskinStart,
      excludeClasses: ["chapter"],
    }) ?? workskin;

  const titleElement = preface ? elementByClass(preface.inner, "h2", ["title"]) : undefined;
  const title = titleElement ? cleanText(titleElement.inner) : "";
  const bylineElement = preface ? elementByClass(preface.inner, "h3", ["byline"]) : undefined;
  let authors = bylineElement ? parseAuthorsFromFragment(bylineElement.inner) : [];
  if (authors.length === 0 && bylineElement) {
    authors = authorFallbackFromHeading(bylineElement.inner);
  }

  const summaryModule = preface ? elementByClass(preface.inner, "div", ["summary"]) : undefined;
  const summaryElement = summaryModule
    ? elementByClass(summaryModule.inner, "blockquote", ["userstuff"]) ??
      elementByClass(summaryModule.inner, "blockquote", ["summary"])
    : preface
      ? elementByClass(preface.inner, "blockquote", ["summary"])
      : undefined;
  const summary = summaryElement ? cleanText(summaryElement.inner) : "";

  const stats = elementByClass(html, "dl", ["stats"]);
  const statsHtml = stats?.inner ?? "";
  const progress = parseChapterProgress(statValue(statsHtml, "chapters"));
  const updatedRaw = statValue(statsHtml, "status") ?? statValue(statsHtml, "published");
  const chapters = parseInitialChapters(html, mediaId, workId, title);

  return {
    item: {
      id: mediaId,
      sourceId: "ao3",
      externalId: workId,
      kind: "novel",
      title,
      coverUrl: "",
      authors,
      tags: parseGroupedDetailTags(html),
      summary: summary || undefined,
      status: statusFromProgress(progress),
      updatedAt: parseDate(updatedRaw, now),
    },
    chapters,
    chapterCount: progress.current,
  };
}

function statValue(statsHtml: string, field: string): string | undefined {
  const pattern = new RegExp(
    `<dt\\b[^>]*class="[^"]*\\b${field}\\b[^"]*"[^>]*>[\\s\\S]*?<\\/dt>\\s*<dd\\b[^>]*class="[^"]*\\b${field}\\b[^"]*"[^>]*>([\\s\\S]*?)<\\/dd>`,
    "i",
  );
  const match = statsHtml.match(pattern);
  return match ? cleanText(match[1]) : undefined;
}

/** Parse the full-page chapter index (`/works/:id/navigate`). */
export function parseAo3NavigateChaptersHtml(html: string, workId: string): Chapter[] {
  const mediaId = `ao3:${workId}`;
  const chapters: Chapter[] = [];
  const seen = new Set<string>();
  const lists = elementsByClass(html, "ol", ["chapter", "index"]);

  for (const list of lists) {
    for (const anchor of scanAnchors(list.inner)) {
      const match = anchor.href?.match(new RegExp(`/works/${workId}/chapters/(\\d+)`));
      if (!match) continue;
      const chapterId = match[1];
      if (seen.has(chapterId)) continue;
      const title = cleanText(anchor.inner);
      seen.add(chapterId);
      chapters.push(makeChapter(mediaId, workId, chapterId, chapters.length, title));
    }
  }
  return chapters;
}

function htmlToBlocks(
  raw: string,
  options: { stripLandmarkHeadings?: boolean; stripNotesHeading?: boolean } = {},
): NovelBlock[] {
  const hrMarker = "\uE000AO3_HR\uE000";
  let html = raw
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<script\b[\s\S]*?<\/script>/gi, "")
    .replace(/<style\b[\s\S]*?<\/style>/gi, "")
    .replace(/<svg\b[\s\S]*?<\/svg>/gi, "")
    .replace(/<noscript\b[\s\S]*?<\/noscript>/gi, "")
    .replace(/<button\b[\s\S]*?<\/button>/gi, "");

  if (options.stripLandmarkHeadings) {
    html = html.replace(
      /<h3\b[^>]*class="[^"]*\blandmark\b[^"]*"[^>]*>[\s\S]*?<\/h3>/gi,
      "",
    );
  }
  if (options.stripNotesHeading) {
    html = html.replace(
      /<h3\b[^>]*class="[^"]*\bheading\b[^"]*"[^>]*>\s*Notes:\s*<\/h3>/gi,
      "",
    );
  }

  html = html
    .replace(/<hr\b[^>]*>/gi, `\n${hrMarker}\n`)
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(
      /<\/(?:p|div|li|dt|dd|dl|ul|ol|blockquote|h[1-6]|pre|table|tr|td|th|section|article|figure|figcaption|header|footer|main|aside|nav)>/gi,
      "\n",
    )
    .replace(/<[^>]*>/g, "");

  const text = decodeHtmlEntities(html).replace(/\u00a0/g, " ").replace(/\r\n?/g, "\n");

  const blocks: NovelBlock[] = [];
  for (const line of text.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (trimmed === hrMarker) {
      blocks.push({ type: "text", text: "* * *" });
      continue;
    }
    blocks.push({ type: "text", text: trimmed });
  }
  return blocks;
}

/** Extract a chapter's public text plus its chapter-scoped author notes as reader blocks. */
export function parseAo3ContentHtml(html: string, chapterId?: string): NovelBlock[] {
  const chaptersRegion = elementById(html, "div", "chapters");
  if (!chaptersRegion) return [];

  let scope = chaptersRegion.inner;
  if (chapterId) {
    const chapterElements = elementsByClass(scope, "div", ["chapter"], {
      excludeClasses: ["preface"],
    });
    const matching = chapterElements.find(
      (element) => chapterIdFromElement(element.inner) === chapterId,
    );
    if (matching) {
      scope = matching.inner;
    } else if (chapterElements.length === 1) {
      scope = chapterElements[0].inner;
    } else if (chapterElements.length > 1) {
      return [];
    }
  }

  const main = elementByClass(scope, "div", ["userstuff"]);
  if (!main) return [];
  const mainBlocks = htmlToBlocks(main.inner, { stripLandmarkHeadings: true });
  if (mainBlocks.length === 0) return [];

  const noteElements = elementsByClass(scope, "div", ["notes"]).filter(
    (note) => !(note.start >= main.start && note.end <= main.end),
  );
  const before: NovelBlock[] = [];
  const after: NovelBlock[] = [];
  for (const note of noteElements) {
    const blocks = htmlToBlocks(note.inner, { stripNotesHeading: true });
    if (blocks.length === 0) continue;
    (note.start < main.start ? before : after).push(...blocks);
  }

  return [...before, ...mainBlocks, ...after];
}

function encodeAo3TagSegment(raw: string): string {
  const escaped = raw
    .trim()
    .replace(/%/g, "*p*")
    .replace(/&/g, "*a*")
    .replace(/\//g, "*s*")
    .replace(/\./g, "*d*")
    .replace(/\?/g, "*q*")
    .replace(/#/g, "*h*");
  return encodeURIComponent(escaped);
}

function authorWorksPath(authorId: string): string {
  const raw = authorId.trim();
  if (!raw) throw new Error("Invalid AO3 author id");
  const path = ao3Path(raw);
  let authorPath: string;
  if (path.startsWith("/users/")) {
    authorPath = path;
  } else if (path.startsWith("/")) {
    throw new Error(`Invalid AO3 author id: ${authorId}`);
  } else {
    authorPath = `/users/${encodeURIComponent(raw)}`;
  }
  const withoutTrailingSlash = authorPath.replace(/\/+$/, "");
  return withoutTrailingSlash.endsWith("/works")
    ? withoutTrailingSlash
    : `${withoutTrailingSlash}/works`;
}

function tagWorksPath(tag: string): string {
  const raw = tag.trim();
  if (!raw) throw new Error("Invalid AO3 tag id");
  if (raw.startsWith("/tags/") || /^https?:\/\//i.test(raw)) {
    const path = ao3Path(raw);
    if (!path.startsWith("/tags/")) throw new Error(`Invalid AO3 tag id: ${tag}`);
    const withoutTrailingSlash = path.replace(/\/+$/, "");
    return withoutTrailingSlash.endsWith("/works")
      ? withoutTrailingSlash
      : `${withoutTrailingSlash}/works`;
  }
  return `/tags/${encodeAo3TagSegment(raw)}/works`;
}

function pagedUrl(path: string, page: number): string {
  return `${SITE_BASE}${path}?page=${page}`;
}

function mergeChapters(chunks: Chapter[][]): Chapter[] {
  const merged: Chapter[] = [];
  const seen = new Set<string>();
  for (const chunk of chunks) {
    for (const chapter of chunk) {
      if (seen.has(chapter.externalId)) continue;
      seen.add(chapter.externalId);
      merged.push({ ...chapter, index: merged.length });
    }
  }
  return merged;
}

function mergeChapterIndex(indexed: Chapter[], initial: Chapter[]): Chapter[] {
  if (indexed.length === 0) return mergeChapters([initial]);
  const indexedById = new Map(indexed.map((chapter) => [chapter.externalId, chapter]));
  const merged: Chapter[] = [];
  const seen = new Set<string>();
  for (const chapter of initial) {
    const chosen = indexedById.get(chapter.externalId) ?? chapter;
    if (seen.has(chosen.externalId)) continue;
    seen.add(chosen.externalId);
    merged.push({ ...chosen, index: merged.length });
  }
  for (const chapter of indexed) {
    if (seen.has(chapter.externalId)) continue;
    seen.add(chapter.externalId);
    merged.push({ ...chapter, index: merged.length });
  }
  return merged;
}

export function createAo3Source(
  transport: HttpTransport = nativeHttpTransport,
): SourceAdapter {
  async function fetchPage(url: string, referer: string): Promise<{ html: string; url: string }> {
    const response = await transport.fetch({
      url,
      method: "GET",
      headers: { ...AO3_HEADERS, Referer: referer },
      timeoutMs: 20_000,
    });
    if (response.status < 200 || response.status >= 300) {
      throw httpStatusError(response.status, url);
    }
    return { html: response.bodyText, url: response.url };
  }

  async function fetchHtml(url: string, referer = `${SITE_BASE}/`): Promise<string> {
    return (await fetchPage(url, referer)).html;
  }

  /**
   * Fetch a page that AO3 can gate behind adult-content confirmation.
   *
   * A confirmed work page redirects to its first chapter without keeping the
   * `view_adult` parameter. Retry the final address once so the redirect does not
   * present the warning again even though the user already confirmed.
   */
  async function fetchGatedHtml(url: string, referer: string, confirmed: boolean): Promise<string> {
    const requestedUrl = adultViewUrl(url, confirmed);
    const page = await fetchPage(requestedUrl, referer);
    if (!confirmed || !isAdultConfirmation(page.html)) return page.html;

    const finalUrl = adultViewUrl(page.url, true);
    if (finalUrl === requestedUrl) return page.html;
    return (await fetchPage(finalUrl, referer)).html;
  }

  function listPage(html: string, page: number): PageResult<MediaItem> {
    const items = parseAo3ListHtml(html);
    const hasNext = nextPageHref(html) !== undefined;
    return {
      items,
      hasNext,
      nextCursor: hasNext ? String(page + 1) : undefined,
    };
  }

  async function fetchChapterIndex(workId: string, confirmed: boolean): Promise<Chapter[]> {
    const workUrl = `${SITE_BASE}/works/${workId}`;
    let html = await fetchGatedHtml(`${workUrl}/navigate`, workUrl, confirmed);
    if (isAdultConfirmation(html)) return [];

    const chunks: Chapter[][] = [];
    const seenPages = new Set<string>();
    for (let page = 1; page <= MAX_CHAPTER_INDEX_PAGES; page += 1) {
      const chapters = parseAo3NavigateChaptersHtml(html, workId);
      if (chapters.length === 0) break;
      const signature = chapters.map((chapter) => chapter.externalId).join(",");
      if (seenPages.has(signature)) break;
      seenPages.add(signature);
      chunks.push(chapters);
      if (nextPageHref(html) === undefined) break;
      try {
        html = await fetchGatedHtml(`${workUrl}/navigate?page=${page + 1}`, workUrl, confirmed);
      } catch {
        break;
      }
      if (isAdultConfirmation(html)) break;
    }
    return mergeChapters(chunks);
  }

  async function pagedList(path: string, cursor?: string): Promise<PageResult<MediaItem>> {
    const page = pageNumber(cursor);
    const html = await fetchHtml(pagedUrl(path, page));
    return listPage(html, page);
  }

  return {
    id: "ao3",
    name: "Archive of Our Own",
    kinds: ["novel"] as readonly MediaKind[],
    defaultReferer: `${SITE_BASE}/`,
    browseTabs: AO3_BROWSE_TABS,
    searchOrders: AO3_SEARCH_ORDERS,

    async discover(_kind, tab, cursor) {
      const page = pageNumber(cursor);
      const sort = BROWSE_SORTS[tab] ?? BROWSE_SORTS.latest;
      const url =
        `${SEARCH_URL}?work_search%5Bsort_column%5D=${sort.column}` +
        `&work_search%5Bsort_direction%5D=${sort.direction}&page=${page}`;
      return listPage(await fetchHtml(url), page);
    },

    async search(_kind, query, cursor, order) {
      const keyword = query.trim();
      if (!keyword) return { items: [], hasNext: false };
      const page = pageNumber(cursor);
      const params = [`work_search%5Bquery%5D=${encodeURIComponent(keyword)}`];
      const sort = order ? SEARCH_SORTS[order] : undefined;
      if (sort) {
        params.push(
          `work_search%5Bsort_column%5D=${sort.column}`,
          `work_search%5Bsort_direction%5D=${sort.direction}`,
        );
      }
      params.push(`page=${page}`);
      const url = `${SEARCH_URL}?${params.join("&")}`;
      return listPage(await fetchHtml(url), page);
    },

    async getDetail(externalId, options): Promise<MediaDetailResult> {
      const workId = externalId.trim();
      if (!/^\d+$/.test(workId)) {
        throw new Error(`Invalid AO3 work id: ${externalId}`);
      }
      const confirmed = options?.adultContentConfirmed === true;
      const workUrl = `${SITE_BASE}/works/${workId}`;
      const detailHtml = await fetchGatedHtml(workUrl, `${SITE_BASE}/`, confirmed);
      if (isAdultConfirmation(detailHtml)) throw adultContentError();
      if (!/id="workskin"/.test(detailHtml)) {
        throw new Error(`Unexpected AO3 work page for ${workId}`);
      }

      const parsed = parseAo3DetailHtml(detailHtml, workId);
      if (!parsed.item.title) {
        throw new Error(`Unexpected AO3 work page for ${workId}`);
      }

      let chapters = parsed.chapters;
      if ((parsed.chapterCount ?? 0) > 1 || chapters.length > 1) {
        try {
          chapters = mergeChapterIndex(await fetchChapterIndex(workId, confirmed), chapters);
        } catch {
          // Keep the chapter selection shown on the work page when the full index is unavailable.
        }
      }
      return { item: parsed.item, chapters };
    },

    async getNovelContent(chapterExternalId, options): Promise<NovelBlock[]> {
      const trimmed = chapterExternalId.trim();
      const match = trimmed.match(/^(\d+)(?:\/(\d+))?$/);
      if (!match) {
        throw new Error(`Invalid AO3 chapter id: ${chapterExternalId}`);
      }
      const confirmed = options?.adultContentConfirmed === true;
      const workId = match[1];
      const chapterId = match[2];
      const workUrl = `${SITE_BASE}/works/${workId}`;
      const url = chapterId ? `${workUrl}/chapters/${chapterId}` : workUrl;
      const html = await fetchGatedHtml(url, workUrl, confirmed);
      if (isAdultConfirmation(html)) throw adultContentError();
      const blocks = parseAo3ContentHtml(html, chapterId);
      if (blocks.length === 0) throw emptyContentError();
      return blocks;
    },

    async getAuthorWorks(authorId, cursor) {
      return pagedList(authorWorksPath(authorId), cursor);
    },

    async getTagWorks(tag, cursor) {
      return pagedList(tagWorksPath(tag), cursor);
    },
  };
}
