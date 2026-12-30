import type { MediaKind } from "../core/types";
import { createPixivSource } from "./illustration/pixiv";
import { createMangaCopySource } from "./manga/mangacopy";
import { createBanshanrenSource } from "./novel/banshanren";
import type { SourceAdapter } from "./types";

const BUILTIN_SOURCES: SourceAdapter[] = [
  createMangaCopySource(),
  createPixivSource(),
  createBanshanrenSource(),
];

export function registerSource(adapter: SourceAdapter): void {
  const existingIdx = BUILTIN_SOURCES.findIndex((s) => s.id === adapter.id);
  if (existingIdx >= 0) {
    BUILTIN_SOURCES[existingIdx] = adapter;
  } else {
    BUILTIN_SOURCES.push(adapter);
  }
}

export function listSources(kind?: MediaKind | "all"): SourceAdapter[] {
  if (!kind || kind === "all") return [...BUILTIN_SOURCES];
  return BUILTIN_SOURCES.filter((source) => source.kinds.includes(kind));
}

export function getSource(sourceId: string): SourceAdapter | undefined {
  return BUILTIN_SOURCES.find((source) => source.id === sourceId);
}
