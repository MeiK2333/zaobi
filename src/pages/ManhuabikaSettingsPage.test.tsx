import { expect, open, test } from "nsh/test";

const viewport = { clock: {}, locale: "zh-CN", width: 390, height: 844 } as const;

test("Manhuabika login validates fields and reports bad credentials", async () => {
  const app = await open("../../test/manhuabika_login.fixture.tsx", viewport);

  await app.press("role:button[登录]");
  expect(app.texts()).toContain("请输入邮箱。");
  expect(app.texts()).toContain("请输入密码。");

  await app.type("id:manhuabika-email", "reader@example.com");
  await app.type("id:manhuabika-password", "wrong");
  await app.press("role:button[登录]");
  await app.waitFor("邮箱或密码不正确。");

  expect(app.texts()).toContain("邮箱或密码不正确。");
  expect(app.storage()["zaobi.manhuabika.session"]).toBe(undefined);
});

test("Manhuabika login shows the account, saves the token and signs out", async () => {
  const app = await open("../../test/manhuabika_login.fixture.tsx", viewport);

  await app.type("id:manhuabika-email", "reader@example.com");
  await app.type("id:manhuabika-password", "correct");
  await app.press("role:button[登录]");
  expect(app.accessibility("role:button[正在登录…]")!.busy).toBe(true);

  await app.waitFor("已登录");
  expect(app.texts()).toContain("Reader");
  expect(app.texts()).toContain("reader@example.com");
  const saved = app.storage()["zaobi.manhuabika.session"];
  expect(saved).toContain("test-token");
  expect(saved).not.toContain("correct");

  await app.press("role:button[退出登录]");
  await app.waitFor("role:button[登录]");
  expect(app.texts()).not.toContain("已登录");
  expect(app.storage()["zaobi.manhuabika.session"]).toBe(undefined);
});

test("Manhuabika blocks the site until sign-in and opens the account page", async () => {
  const app = await open("../../test/discover_persist.fixture.tsx", viewport);

  await app.press("role:button[哔咔漫画]");
  expect(app.texts()).toContain("需要登录哔咔漫画");
  expect(app.texts()).toContain("登录后才能浏览和阅读漫画。");
  expect(app.texts()).not.toContain("搜索");

  await app.press("role:button[登录…]");
  expect(app.texts()).toContain("哔咔漫画账号");
  expect(app.texts()).toContain("使用哔咔账号登录。登录令牌只保存在本机，不保存密码。");
});

test("Manhuabika shows the site once a session exists", async () => {
  const app = await open("../../test/manhuabika_site.fixture.tsx", viewport);

  await app.press("role:button[哔咔漫画]");
  expect(app.texts()).not.toContain("需要登录哔咔漫画");
  await app.waitFor("登录后可浏览");

  expect(app.texts()).toContain("登录后可浏览");
});
