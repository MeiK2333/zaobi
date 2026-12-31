import { expect, test } from "nsh/test";
import { groupPages, prefetchOrder } from "./src/readers/manga/navigation";

test("Manga navigation never skips a portrait before a landscape spread", () => {
  const pages = [1, 2, 1, 1, 1, 2, 2, 1].map((width, i) => ({ url: String(i), width, height: 1 }));
  const { spreads, starts, index } = groupPages(pages, true, false);
  expect(starts).toEqual([0, 1, 2, 4, 5, 6, 7]);
  expect(index).toEqual([0, 1, 2, 2, 3, 4, 5, 6]);
  expect(spreads.flat()).toEqual(pages);
  expect(groupPages(pages, false, true).starts).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
});

test("Manga navigation can offset a cover and update a newly discovered spread", () => {
  const pages = [0, 1, 2, 3, 4].map(i => ({ url: String(i) }));
  expect(groupPages(pages, true, true).starts).toEqual([0, 1, 3]);
  expect(groupPages(pages, true, false, new Set([pages[1]])).starts).toEqual([0, 1, 2, 4]);
});

test("Manga prefetch excludes the viewport, follows direction and clamps to chapter edges", () => {
  expect(prefetchOrder(5, 6, 10, 1)).toEqual([7, 8, 9, 4]);
  expect(prefetchOrder(5, 5, 10, -1)).toEqual([4, 3, 2, 6]);
  expect(prefetchOrder(0, 2, 4, -1)).toEqual([3]);
  expect(prefetchOrder(0, 0, 1, 1)).toEqual([]);
});
