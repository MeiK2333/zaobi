import { expect, open, test } from "nsh/test";
import { Ech } from "zaobi-native";

const ZH_STAGES = [
  "正在初始化…",
  "正在连接初始服务器…",
  "正在获取加密配置…",
  "正在测试加密连接…",
];

const EN_STAGES = [
  "Initializing…",
  "Connecting to bootstrap server…",
  "Fetching encryption config…",
  "Testing encrypted connection…",
];

for (const colorScheme of ["light", "dark"] as const) {
  test(`4-stage ECH startup then main screen (${colorScheme})`, async () => {
    const app = await open("./test/startup.fixture.tsx", {
      clock: {},
      colorScheme,
      locale: "zh-CN",
      storage: { scenario: "success" },
    });
    const ring = app.layout("id:startup-ring")!;
    expect(ring.width).toBeGreaterThan(0);
    expect(ring.height).toBe(ring.width);

    for (const [index, label] of ZH_STAGES.entries()) {
      expect(app.texts()).toContain(`${(index + 1) * 25}%`);
      expect(app.texts()).toContain(label);
      await app.clock!.runFor(600);
    }

    expect(app.texts()).toContain("DoH + ECH 已就绪（22 个 CF 网段）");
    expect(app.texts()).toContain("0");
    await app.press("Tap");
    await app.press("Tap");
    expect(app.texts()).toContain("2");

    await app.press("id:open-gallery");
    expect(app.texts()).toContain("zaobi 设计系统评审页");
    await app.press("id:gallery-close");
    expect(app.texts()).toContain("DoH + ECH 已就绪（22 个 CF 网段）");
  });
}

test("4-stage ECH startup renders in English for en-US locale", async () => {
  const app = await open("./test/startup.fixture.tsx", {
    clock: {},
    locale: "en-US",
    storage: { scenario: "success" },
  });

  for (const [index, label] of EN_STAGES.entries()) {
    expect(app.texts()).toContain(`${(index + 1) * 25}%`);
    expect(app.texts()).toContain(label);
    await app.clock!.runFor(600);
  }

  expect(app.texts()).toContain("DoH + ECH ready (22 CF ranges)");
});

test("startup failure shows error and recovers on retry", async () => {
  const app = await open("./test/startup.fixture.tsx", {
    clock: {},
    locale: "zh-CN",
    storage: { scenario: "fail-then-retry" },
  });

  await app.clock!.runFor(1200);
  expect(app.texts()).toContain("无法连接初始服务器");
  expect(app.texts()).toContain("重试");
  expect(app.texts()).toContain("跳过");

  await app.press("id:startup-retry");
  await app.clock!.runFor(2400);
  expect(app.texts()).toContain("DoH + ECH 已就绪（22 个 CF 网段）");
});

test("startup failure allows skipping to direct mode", async () => {
  const app = await open("./test/startup.fixture.tsx", {
    clock: {},
    locale: "zh-CN",
    storage: { scenario: "fail-then-skip" },
  });

  await app.clock!.runFor(1800);
  expect(app.texts()).toContain("获取加密配置超时");

  await app.press("id:startup-skip");
  await app.clock!.runFor(50);
  expect(app.texts()).toContain("直连模式（已跳过 ECH）");
});

test("fast backend stages still respect minimum display time per step", async () => {
  const app = await open("./test/startup.fixture.tsx", {
    clock: {},
    locale: "zh-CN",
    storage: { scenario: "instant" },
  });

  for (const [index, label] of ZH_STAGES.entries()) {
    expect(app.texts()).toContain(`${(index + 1) * 25}%`);
    expect(app.texts()).toContain(label);
    await app.clock!.runFor(320);
  }

  expect(app.texts()).toContain("DoH + ECH 已就绪（22 个 CF 网段）");
});

for (const colorScheme of ["light", "dark"] as const) {
  test(`UI gallery renders core controls and live locale switching (${colorScheme})`, async () => {
    const app = await open("./test/gallery.fixture.tsx", {
      colorScheme,
      locale: "zh-CN",
    });
    expect(app.texts()).toContain("UI 组件库");
    expect(app.texts()).toContain("主操作");
    expect(app.texts()).toContain("自动预加载下一话");

    await app.press("id:gallery-checkbox");
    await app.press("id:gallery-switch");
    await app.press("id:gallery-tab-library");

    // Live switch to English
    await app.press("id:gallery-lang-en");
    expect(app.texts()).toContain("UI gallery");
    expect(app.texts()).toContain("Primary action");

    await app.press("id:gallery-open-dialog");
    expect(app.texts()).toContain("Clear image cache?");
    await app.press("id:gallery-dialog-confirm");
  });
}

test("native Ech bridge switches to direct mode and reports status", async () => {
  await Ech.useDirect();
  const status = await Ech.getStatus();
  expect(status.mode).toBe("direct");
  expect(status.ready).toBe(true);
  expect(status.cfCidrCount).toBe(0);
  expect(status.expiresAt).toBe(null);
});
