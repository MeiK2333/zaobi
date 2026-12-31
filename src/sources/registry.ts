import { signal } from "nsh";
import type { MediaKind } from "../core/types";
import { createPixivSource } from "./illustration/pixiv";
import { createEhentaiSource } from "./manga/ehentai";
import { createJmSource } from "./manga/jm";
import { createManhuabikaSource } from "./manga/manhuabika";
import { createMangaCopySource } from "./manga/mangacopy";
import { createManhuaguiSource } from "./manga/manhuagui";
import { createNhentaiSource } from "./manga/nhentai";
import { createAsianfanficsSource } from "./novel/asianfanfics";
import { createAo3Source } from "./novel/ao3";
import { createBanshanrenSource } from "./novel/banshanren";
import { createBiquge365Source } from "./novel/biquge365";
import { createD8zwSource } from "./novel/d8zw";
import { createDingdianXiaoshuoSource } from "./novel/dingdian_xiaoshuo";
import { createDushu96Source } from "./novel/dushu96";
import { createPixivNovelSource } from "./novel/pixivNovel";
import { createRoyalroadSource } from "./novel/royalroad";
import { createWuxiaworldSource } from "./novel/wuxiaworld";
import { createXbiqugeInfoSource } from "./novel/xbiquge_info";
import type { SourceAdapter } from "./types";

const BUILTIN_SOURCES: SourceAdapter[] = [
  createMangaCopySource(),
  createManhuaguiSource(),
  createJmSource(),
  createNhentaiSource(),
  createEhentaiSource(),
  createManhuabikaSource(),
  createPixivSource(),
  createPixivNovelSource(),
  createBanshanrenSource(),
  createD8zwSource(),
  createXbiqugeInfoSource(),
  createBiquge365Source(),
  createDushu96Source(),
  createDingdianXiaoshuoSource(),
  createAsianfanficsSource(),
  createAo3Source(),
  createWuxiaworldSource(),
  createRoyalroadSource(),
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
