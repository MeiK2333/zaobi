import { expect, open, test } from "nsh/test";

const reader = () => open("../../../test/paged_viewport.fixture.tsx", { width: 390, height: 844, clock: {}, locale: "zh-CN" });
const page = "id:manga-paged-scroll";

test("paged viewport exposes the reading menu without pointer gestures", async () => {
  const app = await open("../../../test/paged_viewport.fixture.tsx", { platform: "macos", clock: {} });
  await app.keyboard.press("Tab");
  await app.keyboard.press("Enter");
  await app.clock!.runFor(260);
  expect(app.texts()).toContain("0:rtl:1");
});

test("paged viewport fits the available height, springs back and mirrors paired pages", async () => {
  const app = await reader();
  expect(app.layout("label:第 1 页")!.height).toBe(app.layout(page)!.height);
  await app.dragAndHold(page, { x: -40, y: 0 });
  await app.drop();
  expect(app.texts()).toContain("0:ltr:1");
  await app.setViewport(844, 390);
  expect(app.layout("label:第 1 页")!.height).toBe(app.layout(page)!.height);
  expect(app.layout("label:第 1 页")!.width).toBe(844);
  await app.drag(page, { x: -250, y: 0 });
  expect(app.layout("label:第 2 页")!.width).toBe(422);
  expect(app.layout("label:第 3 页")!.x).toBe(422);
  await app.press(page, { position: { x: 422, y: 200 } });
  await app.clock!.runFor(260);
  expect(app.layout("label:第 2 页")!.x).toBe(422);
  expect(app.layout("label:第 3 页")!.x).toBe(0);
});

test("paged viewport follows a swipe and reverses direction with reading order", async () => {
  const app = await reader();
  await app.drag(page, { x: -160, y: 0 });
  expect(app.texts()).toContain("1:ltr:1");
  await app.press(page, { position: { x: 195, y: 200 } });
  await app.clock!.runFor(260);
  expect(app.texts()).toContain("1:rtl:1");
  await app.drag(page, { x: -160, y: 0 });
  expect(app.texts()).toContain("0:rtl:1");
});

test("paged viewport delays side taps so double taps zoom instead of turning", async () => {
  const app = await reader();
  const right = { position: { x: 350, y: 200 } };
  await app.press(page, right);
  await app.press(page, right);
  await app.clock!.runFor(260);
  expect(app.texts()).toContain("0:ltr:2");
  await app.drag(page, { x: -160, y: 0 });
  expect(app.texts()).toContain("0:ltr:2");
  await app.press(page, right);
  await app.press(page, right);
  await app.clock!.runFor(260);
  expect(app.texts()).toContain("0:ltr:1");
  await app.press(page, right);
  await app.clock!.runFor(260);
  expect(app.texts()).toContain("1:ltr:1");
});
