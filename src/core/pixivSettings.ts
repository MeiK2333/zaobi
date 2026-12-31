import { signal, Storage } from "nsh";

export const SEARCH_SITES = ["official", "hibiapi.getloli.com"] as const;
export const IMAGE_SITES = ["official", "i.pixiv.re", "i.pixiv.nl", "i.pixiv.cat"] as const;

function preference<T extends string>(key: string, options: readonly T[]) {
  const current = signal<T>(options[0]);
  const allowed = (value: string | null) => options.find((option) => option === value);
  return {
    read: () => current(),
    async load() {
      const saved = await Storage.getItem(key).catch(() => null);
      current.set(allowed(saved) ?? options[0]);
    },
    async save(value: string) {
      const next = allowed(value);
      if (!next) throw new Error("Invalid Pixiv site");
      await Storage.setItem(key, next);
      current.set(next);
    },
  };
}

const search = preference("zaobi.pixiv.search", SEARCH_SITES);
const image = preference("zaobi.pixiv.image", IMAGE_SITES);
export const pixivSearchSite = search.read;
export const pixivImageSite = image.read;
export const setPixivSearchSite = search.save;
export const setPixivImageSite = image.save;

/** Only restore allowlisted hosts; missing or malformed preferences use official endpoints. */
export async function loadPixivSettings() {
  await Promise.all([search.load(), image.load()]);
}
