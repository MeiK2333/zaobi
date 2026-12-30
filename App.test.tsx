import { expect, open, test } from "nsh/test";

for (const colorScheme of ["light", "dark"] as const) {
  test(`startup preview then counter (${colorScheme})`, async () => {
    const app = await open("./App.tsx", { clock: {}, colorScheme });
    const ring = app.layout("id:startup-ring")!;
    expect(ring.width).toBeGreaterThan(0);
    expect(ring.height).toBe(ring.width);
    for (const [index, label] of ["正在初始化…", "正在连接初始服务器…", "正在获取加密配置…", "正在测试加密连接…"].entries()) {
      expect(app.texts()).toContain(`${(index + 1) * 25}%`);
      expect(app.texts()).toContain(label);
      await app.clock!.runFor(600);
    }
    expect(app.texts()).toContain("0");
    await app.press("Tap");
    await app.press("Tap");
    expect(app.texts()).toContain("2");
  });
}
