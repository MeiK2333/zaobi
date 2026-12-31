import { signal } from "nsh";
import type { MediaKind } from "../core/types";
import { createPixivSource } from "./illustration/pixiv";
import { createJmSource } from "./manga/jm";
import { createMangaCopySource } from "./manga/mangacopy";
import { createManhuaguiSource } from "./manga/manhuagui";
import { createBanshanrenSource } from "./novel/banshanren";
import { createPixivNovelSource } from "./novel/pixivNovel";
import type { SourceAdapter } from "./types";

const BUILTIN_SOURCES: SourceAdapter[] = [
  createMangaCopySource(),
  createManhuaguiSource(),
  createJmSource(),
  createPixivSource(),
  createPixivNovelSource(),
  createBanshanrenSource(),
];

const _version = signal(0);

export function registerSource(adapter: SourceAdapter): void {
  const existingIdx = BUILTIN_SOURCES.findIndex((s) => s.id === adapter.id);
  if (existingIdx >= 0) {
    BUILTIN_SOURCES[existingIdx] = adapter;
  } else {
    BUILTIN_SOURCES.push(adapter);
  }
  _version.update((v) => v + 1);
}

export function listSources(kind?: MediaKind | "all"): SourceAdapter[] {
  void _version();
  if (!kind || kind === "all") return [...BUILTIN_SOURCES];
  return BUILTIN_SOURCES.filter((source) => source.kinds.includes(kind));
}

export function getSource(sourceId: string): SourceAdapter | undefined {
  void _version();
  return BUILTIN_SOURCES.find((source) => source.id === sourceId);
}
