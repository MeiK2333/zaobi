import { mount, Storage } from "nsh";
import type { PixivSpeedReport } from "../src/core/pixivSpeedTest";
import { PixivSettingsPage } from "../src/pages/PixivSettingsPage";

const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

const results: PixivSpeedReport = {
  search: [
    { group: "search", site: "official", status: "ok", latencyMs: 320 },
    { group: "search", site: "hibiapi.getloli.com", status: "failed" },
  ],
  image: [
    { group: "image", site: "official", status: "ok", latencyMs: 260 },
    { group: "image", site: "i.pixiv.re", status: "ok", latencyMs: 140 },
    { group: "image", site: "i.pixiv.nl", status: "failed" },
    { group: "image", site: "i.pixiv.cat", status: "ok", latencyMs: 300 },
  ],
  fastest: { search: "official", image: "i.pixiv.re" },
  imageUnavailable: false,
};

const unavailable: PixivSpeedReport = {
  search: results.search,
  image: [],
  fastest: { search: "official" },
  imageUnavailable: true,
};

async function runSpeedTest(): Promise<PixivSpeedReport> {
  const scenario = (await Storage.getItem("scenario")) ?? "results";
  await delay(500);
  if (scenario === "unavailable") return unavailable;
  if (scenario === "error") throw new Error("speed test failed");
  return results;
}

mount(() => <PixivSettingsPage onBack={() => undefined} speedTest={runSpeedTest} />);
