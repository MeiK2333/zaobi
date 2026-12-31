import { expect, open, test } from "nsh/test";

const strip = () => open("../../../test/strip_viewport.fixture.tsx", { clock: {}, width: 360, height: 720 });
const viewport = "id:manga-webtoon-list";

test("strip double tap zooms around the current image without opening the menu", async () => {
  const app = await strip();
  await app.press(viewport);
  await app.press(viewport);
  await app.clock!.runFor(300);
  expect(app.texts()).toContain("0:false:2");
  await app.press(viewport);
  await app.press(viewport);
  await app.clock!.runFor(300);
  expect(app.texts()).toContain("0:false:1");
  expect(app.texts()).toContain("1:0.50:1");
});

test("strip restores within a long image, leaves symmetric side margins, and joins adjacent rows without gaps", async () => {
  const app = await strip();
  expect(app.texts()).toContain("1:0.50:1");
  expect(app.layout("id:manga-strip-1")!.y).toBe(-656);
  await app.press("role:button[Start]");
  const first = app.layout("id:manga-strip-0")!;
  const next = app.layout("id:manga-strip-1")!;
  expect(first.x).toBe(16);
  expect(first.width).toBe(328);
  expect(next.x).toBe(first.x);
  expect(next.width).toBe(first.width);
  expect(next.height).toBe(1312);
  expect(next.y).toBe(first.y + first.height);
  await app.scroll(viewport, 656);
  expect(app.texts()).toContain("1:0.25:1");
});

test("strip tap opens the menu and pulling beyond either edge switches chapters", async () => {
  const app = await strip();
  await app.press(viewport);
  await app.clock!.runFor(300);
  expect(app.texts()).toContain("0:true:1");
  await app.press("role:button[Start]");
  await app.drag(viewport, { y: 100 });
  expect(app.texts()).toContain("-1:true:1");
  await app.press("role:button[End]");
  await app.drag(viewport, { y: -100 });
  expect(app.texts()).toContain("1:true:1");
});
