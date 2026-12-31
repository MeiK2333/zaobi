export type MediaKind = "novel" | "manga" | "illustration";

export type MediaKindFilter = "all" | MediaKind;

export type AppTab = "discover" | "library" | "history" | "settings";

export interface NamedRef {
  id?: string;
  name: string;
}

export interface MediaItem {
  /** Global stable ID: `${sourceId}:${externalId}` */
  id: string;
  sourceId: string;
  externalId: string;
  kind: MediaKind;
  title: string;
  coverUrl: string;
  coverReferer?: string;
  authors: NamedRef[];
  tags: NamedRef[];
  summary?: string;
  status?: "ongoing" | "completed" | "unknown";
  updatedAt: number;
}

export interface Chapter {
  /** Global stable ID: `${mediaId}:${externalId}` */
  id: string;
  mediaId: string;
  externalId: string;
  index: number;
  title: string;
  volume?: string;
  pageCount?: number;
  publishedAt?: number;
}

export type NovelBlock =
  | { type: "text"; text: string }
  | {
      type: "image";
      url: string;
      referer?: string;
      width?: number;
      height?: number;
      caption?: string;
    };

export interface ImageAsset {
  url: string;
  thumbUrl?: string;
  originalUrl?: string;
  referer?: string;
  width?: number;
  height?: number;
}

export interface LibraryEntry {
  mediaId: string;
  category: string;
  addedAt: number;
  updatedAt: number;
  item?: MediaItem;
}

export type ReadPosition =
  | { kind: "novel"; scrollY: number; blockIndex: number; charOffset?: number }
  | { kind: "manga"; page: number; total: number; fraction?: number }
  | { kind: "illustration"; index: number };

export interface ReadHistoryEntry {
  mediaId: string;
  chapterId?: string;
  chapterTitle?: string;
  position: ReadPosition;
  lastReadAt: number;
  updatedAt: number;
  item?: MediaItem;
}

export type DownloadStatus = "queued" | "downloading" | "completed" | "failed" | "paused";

export interface DownloadTask {
  id: string;
  mediaId: string;
  kind: MediaKind;
  title: string;
  status: DownloadStatus;
  progress: number;
  total: number;
  localDir?: string;
  errorMsg?: string;
  updatedAt: number;
  chapterId?: string;
  chapterExternalId?: string;
  chapterIndex: number;
  byteSize: number;
  payloadJson?: string;
}

export interface DetailSnapshot {
  mediaId: string;
  item?: MediaItem;
  chapters?: Chapter[];
  images?: ImageAsset[];
  updatedAt: number;
}

export interface OfflineImageEntry {
  fileName: string;
  fileUrl: string;
  width: number;
  height: number;
  byteSize: number;
  mimeType: string;
  originalUrl: string;
}

export interface OfflineImageManifest {
  kind: string;
  pages: OfflineImageEntry[];
}

export interface DownloadedWorkGroup {
  mediaId: string;
  kind: MediaKind;
  title: string;
  item?: MediaItem;
  coverUrl?: string;
  tasks: DownloadTask[];
  queueTasks: DownloadTask[];
  completedCount: number;
  totalCount: number;
  activeCount: number;
  pausedCount: number;
  failedCount: number;
  currentTask?: DownloadTask;
  totalBytes: number;
  latestUpdatedAt: number;
}

export type MangaReadMode = "webtoon" | "single-ltr" | "single-rtl" | "double";

/** One work's reading layout; offset leaves the first portrait page unpaired. */
export interface MangaPreferences {
  mode: "webtoon" | "single" | "double";
  rtl: boolean;
  offset: boolean;
}

export type NovelReadMode = "paged" | "scroll";

export type NovelTheme = "system" | "paper" | "sepia" | "green" | "night";

export interface ReaderSettings {
  mangaMode: MangaReadMode;
  mangaRtl?: boolean;
  mangaOffset?: boolean;
  mangaByItem?: Record<string, MangaPreferences>;
  mangaHintSeen?: boolean;
  novelMode: NovelReadMode;
  novelFontSize: number;
  novelLineHeight: number;
  novelParagraphGap: number;
  novelHorizontalPadding: number;
  novelFirstLineIndent: boolean;
  novelSingleColumn: boolean;
  novelTheme: NovelTheme;
}

export const DEFAULT_READER_SETTINGS: ReaderSettings = {
  mangaMode: "webtoon",
  novelMode: "paged",
  novelFontSize: 18,
  novelLineHeight: 1.75,
  novelParagraphGap: 16,
  novelHorizontalPadding: 20,
  novelFirstLineIndent: true,
  novelSingleColumn: false,
  novelTheme: "system",
};

export interface HomeSitePreferences {
  /** Saved site IDs in user-preferred order; unknown IDs are ignored on read. */
  order: string[];
  /** Hidden site IDs excluded from the normal Home grid; at least one site remains visible. */
  hidden: string[];
}

export const DEFAULT_HOME_SITE_PREFERENCES: HomeSitePreferences = {
  order: [],
  hidden: [],
};
