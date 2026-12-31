import { listSources } from "../sources/registry";

/** Navigation groups only. Persisted media IDs always use the original source ID. */
export interface Site {
  id: string;
  name: string;
  sourceIds: readonly string[];
}

export function listSites(): Site[] {
  const sites = new Map<string, Site>();
  for (const source of listSources()) {
    const id = source.id === "pixiv-novel" ? "pixiv" : source.id;
    const existing = sites.get(id);
    sites.set(id, {
      id,
      name: existing?.name ?? source.name,
      sourceIds: [...(existing?.sourceIds ?? []), source.id],
    });
  }
  return [...sites.values()];
}
