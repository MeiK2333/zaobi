import { platform } from "nsh";
import { FileDialog } from "nsh/desktop";
import {
  Ech,
  Http,
  ImageCache,
  type EchStatus,
  type HttpFetchRequest,
  type HttpFetchResponse,
  type ImageCacheStats,
  type ImagePrefetchItem,
  type ImageResolveRequest,
  type ImageSaveRequest,
  type ImageSaveResult,
  type ResolvedImage,
} from "zaobi-native";

export {
  Ech,
  Http,
  ImageCache,
  type EchStatus,
  type HttpFetchRequest,
  type HttpFetchResponse,
  type ImageCacheStats,
  type ImagePrefetchItem,
  type ImageResolveRequest,
  type ImageSaveRequest,
  type ImageSaveResult,
  type ResolvedImage,
};

export interface EchStartupDriver {
  init(): Promise<void>;
  connectBootstrap(bootstrapDoh?: string): Promise<string>;
  fetchConfig(bootstrapDoh: string): Promise<void>;
  verifyAndFinish(): Promise<EchStatus>;
  useDirect(): Promise<void>;
}

export const nativeEchDriver: EchStartupDriver = {
  init: () => Ech.init(),
  connectBootstrap: (bootstrapDoh?: string) => Ech.connectBootstrap(bootstrapDoh),
  fetchConfig: (bootstrapDoh: string) => Ech.fetchConfig(bootstrapDoh),
  verifyAndFinish: () => Ech.verifyAndFinish(),
  useDirect: () => Ech.useDirect(),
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

  const destinationPath = await FileDialog.saveFile({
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
