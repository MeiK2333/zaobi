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
  type DownloadAssetInput,
  type DownloadEnqueueRequest,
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
  type DownloadAssetInput,
  type DownloadEnqueueRequest,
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
