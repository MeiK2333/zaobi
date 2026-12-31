import { pixivImageSite } from "../core/pixivSettings";

const PIXIV_CDN = /^https?:\/\/((?:[a-z0-9-]+\.)+pximg\.net|i\.pixiv\.(?:re|nl|cat))(?=\/|$)/i;

/** Re-resolve legacy mirror URLs in saved works as well as fresh Pixiv CDN URLs. */
export function rewritePixivImageUrl(rawUrl?: string | null): string {
  const url = rawUrl?.trim() ?? "";
  const match = PIXIV_CDN.exec(url);
  if (!match) return url;
  const site = pixivImageSite();
  const official = match[1].toLowerCase().endsWith(".pximg.net") ? match[1] : "i.pximg.net";
  return `https://${site === "official" ? official : site}${url.slice(match[0].length)}`;
}
