import type { MediaItem } from "../core/types";
import type { PixivSearchIllustItem } from "./illustration/pixiv";
import { fetchJson, type HttpTransport, type PageResult, type SearchOrder } from "./types";

interface HibiWork {
  id: number;
  title: string;
  type?: string;
  caption?: string;
  create_date?: string;
  user?: { id: number; name: string };
  tags?: Array<{ name: string }>;
  image_urls?: { medium?: string; large?: string; square_medium?: string };
  visible?: boolean;
  is_muted?: boolean;
}

interface HibiResult {
  illusts?: HibiWork[];
  novels?: HibiWork[];
  next_url?: string | null;
}

/** Hibi uses Pixiv app-API fields; reuse the existing web parsers for local IDs and metadata. */
export async function searchHibiPixiv(
  transport: HttpTransport,
  kind: "illustration" | "novel",
  query: string,
  mode: "s_tag" | "s_tag_full",
  page: number,
  parse: (work: PixivSearchIllustItem & { description?: string }) => MediaItem | null,
  order: SearchOrder = "latest",
): Promise<PageResult<MediaItem>> {
  const route = kind === "novel" ? "search_novel" : "search";
  const target = mode === "s_tag_full" ? "exact_match_for_tags" : "partial_match_for_tags";
  const sort = order === "oldest" ? "date_asc" : "date_desc";
  const orderParam = kind === "novel" ? "sort" : "order";
  const url =
    `https://hibiapi.getloli.com/api/pixiv/${route}` +
    `?word=${encodeURIComponent(query.trim())}&mode=${target}&${orderParam}=${sort}&page=${page}`;
  const body = await fetchJson<HibiResult>(transport, url, { "Accept-Language": "zh-CN" });
  const works = kind === "novel" ? body?.novels : body?.illusts;
  if (!Array.isArray(works)) throw new Error("Invalid Pixiv search response from hibiapi.getloli.com");

  const items: MediaItem[] = [];
  for (const work of works) {
    if (!work || !Number.isSafeInteger(work.id) || work.id <= 0 || typeof work.title !== "string") continue;
    if (work.visible === false || work.is_muted || work.type === "manga") continue;
    const cover = work.image_urls?.medium ?? work.image_urls?.large ?? work.image_urls?.square_medium;
    const item = parse({
      id: work.id,
      title: work.title,
      description: typeof work.caption === "string" ? work.caption : undefined,
      updateDate: typeof work.create_date === "string" ? work.create_date : undefined,
      userId: Number.isSafeInteger(work.user?.id) ? work.user?.id : undefined,
      userName: typeof work.user?.name === "string" ? work.user.name : undefined,
      tags: Array.isArray(work.tags) ? work.tags.filter((tag) => typeof tag?.name === "string").map((tag) => tag.name) : [],
      // Do not turn third-party search responses into arbitrary image requests.
      url: typeof cover === "string" && /^https:\/\/i\.pximg\.net\//i.test(cover) ? cover : undefined,
    });
    if (item) items.push(item);
  }
  // next_url points at Pixiv's app API, not the user's selected search site.
  const hasNext = works.length > 0 && Boolean(body.next_url);
  return { items, hasNext, nextCursor: hasNext ? String(page + 1) : undefined };
}
