import { platform } from "nsh";
import * as Desktop from "nsh/desktop";
import {
  Db,
  Downloads,
  Ech,
  Http,
  ImageCache,
  Jm,
  type BackupImportResult,
  type DetailSnapshotRequest,
  type DetailSnapshotRow,
  type DownloadAssetInput,
  type DownloadAssetsRequest,
  type DownloadCoverRequest,
  type DownloadEnqueueRequest,
  type DownloadNovelRequest,
  type DownloadStatusUpdate,
  type DownloadTaskInput,
  type DownloadTaskRow,
  type EchStatus,
  type HistoryRow,
  type HistoryWriteRequest,
  type HttpFetchRequest,
  type HttpFetchResponse,
  type ImageCacheLimitRequest,
  type ImageCacheStats,
  type ImagePrefetchItem,
  type ImageResolveRequest,
  type ImageSaveRequest,
  type ImageSaveResult,
  type LibraryRow,
  type ResolvedImage,
} from "zaobi-native";

export {
  Db,
  Downloads,
  Ech,
  Http,
  ImageCache,
  Jm,
  type BackupImportResult,
  type DetailSnapshotRequest,
  type DetailSnapshotRow,
  type DownloadAssetInput,
  type DownloadAssetsRequest,
  type DownloadCoverRequest,
  type DownloadEnqueueRequest,
  type DownloadNovelRequest,
  type DownloadStatusUpdate,
  type DownloadTaskInput,
  type DownloadTaskRow,
  type EchStatus,
  type HistoryRow,
  type HistoryWriteRequest,
  type HttpFetchRequest,
  type HttpFetchResponse,
  type ImageCacheLimitRequest,
  type ImageCacheStats,
  type ImagePrefetchItem,
  type ImageResolveRequest,
  type ImageSaveRequest,
  type ImageSaveResult,
  type LibraryRow,
  type ResolvedImage,
};

export type NetworkMode = "ech" | "partial" | "direct";

export interface EchStartupDriver {
  init(): Promise<void>;
  connectBootstrap(bootstrapDoh?: string): Promise<string>;
  fetchConfig(bootstrapDoh: string): Promise<void>;
  verifyAndFinish(): Promise<EchStatus>;
  useDirect(): Promise<void>;
  setMode?(mode: NetworkMode): Promise<EchStatus>;
}

export const nativeEchDriver: EchStartupDriver = {
  init: () => Ech.init(),
  connectBootstrap: (bootstrapDoh?: string) => Ech.connectBootstrap(bootstrapDoh),
  fetchConfig: (bootstrapDoh: string) => Ech.fetchConfig(bootstrapDoh),
  verifyAndFinish: () => Ech.verifyAndFinish(),
  useDirect: () => Ech.useDirect(),
  setMode: (mode: NetworkMode) => Ech.setMode(mode),
};

export type SaveImageOutcome =
  | { status: "saved"; savedPath: string; byteSize: number }
  | { status: "cancelled" }
  | { status: "unsupported" };

const MAX_RESOLVED_IMAGE_CACHE_ENTRIES = 400;
const resolvedImageCache = new Map<string, ResolvedImage>();

export function getCachedResolvedImage(url: string): ResolvedImage | undefined {
  const hit = resolvedImageCache.get(url);
  if (!hit) return undefined;
  resolvedImageCache.delete(url);
  resolvedImageCache.set(url, hit);
  return hit;
}

export function setCachedResolvedImage(url: string, info: ResolvedImage): void {
  if (resolvedImageCache.has(url)) {
    resolvedImageCache.delete(url);
  } else if (resolvedImageCache.size >= MAX_RESOLVED_IMAGE_CACHE_ENTRIES) {
    const oldestKey = resolvedImageCache.keys().next().value;
    if (oldestKey !== undefined) {
      resolvedImageCache.delete(oldestKey);
    }
  }
  resolvedImageCache.set(url, info);
}

export function deleteCachedResolvedImage(url: string): boolean {
  return resolvedImageCache.delete(url);
}

/** Clear the in-memory resolved image index (call after clearing or disabling disk cache). */
export function clearResolvedImageCache(): void {
  resolvedImageCache.clear();
}

/**
 * Save a cached image to a user-chosen destination.
 * Desktop uses the native Save File dialog + Rust atomic copy;
 * mobile photo-library export will be wired in Phase 2/4.
 */
export async function saveCachedImage(
  localPath: string,
  suggestedFileName: string,
): Promise<SaveImageOutcome> {
  if (!platform.desktop) {
    return { status: "unsupported" };
  }

  const destinationPath = await Desktop.FileDialog.saveFile({
    fileName: suggestedFileName,
  });
  if (!destinationPath) {
    return { status: "cancelled" };
  }

  const result = await ImageCache.saveFile({
    localPath,
    destinationPath,
  });
  return {
    status: "saved",
    savedPath: result.savedPath,
    byteSize: result.byteSize,
  };
}
