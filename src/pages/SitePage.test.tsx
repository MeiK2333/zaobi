import { expect, open, test } from "nsh/test";

test("Discover loading text follows the muted text token in dark mode", async () => {
  const app = await open("../../test/loading.fixture.tsx", {
    platform: "macos",
    width: 1024,
    height: 768,
    locale: "zh-CN",
    colorScheme: "dark",
  });

  expect(app.spanStyle("text:加载中").color).toBe(
    app.spanStyle("text:Muted reference").color,
  );
});
