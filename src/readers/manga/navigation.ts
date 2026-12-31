import type { ImageAsset } from "../../core/types";

/** Source page numbers stay stable when switching modes or correcting a spread. */
export function groupPages(pages: ImageAsset[], double: boolean, offset: boolean, wide?: Set<ImageAsset>) {
  const spreads: ImageAsset[][] = [];
  const starts: number[] = [];
  const index: number[] = [];
  const landscape = (p: ImageAsset) => wide?.has(p) || (p.height && p.width && p.width > p.height);
  for (let i = 0; i < pages.length;) {
    const pair = double && !(offset && i === 0) && pages[i + 1] &&
      !landscape(pages[i]) && !landscape(pages[i + 1]);
    starts.push(i);
    index.push(spreads.length);
    if (pair) index.push(spreads.length);
    spreads.push(pair ? [pages[i], pages[i + 1]] : [pages[i]]);
    i += pair ? 2 : 1;
  }
  return { spreads, starts, index };
}

/** Visible pages are loaded by the viewport, never queued behind speculative work. */
export function prefetchOrder(first: number, last: number, total: number, direction: number) {
  const result: number[] = [];
  for (const n of [1, 2, 3, -1]) {
    const delta = direction * n;
    const page = (delta > 0 ? last : first) + delta;
    if (page >= 0 && page < total) result.push(page);
  }
  return result;
}
