import { mount, Storage } from "nsh";
import { ZaobiApp } from "../src/app/ZaobiApp";
import type { EchStartupDriver, EchStatus } from "../src/core/bridge";

const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

const readyStatus: EchStatus = {
  mode: "ech",
  ready: true,
  configDomain: "cloudflare-ech.com",
  bootstrapDoh: "https://dns.alidns.com/dns-query",
  cfCidrCount: 22,
  expiresAt: 1_800_000_000,
};

function createFixtureDriver(): EchStartupDriver {
  let attempts = 0;
  let scenario = "success";

  return {
    async init() {
      attempts += 1;
      scenario = (await Storage.getItem("scenario")) ?? "success";
      if (scenario !== "instant") {
        await delay(600);
      }
    },
    async connectBootstrap() {
      if (scenario !== "instant") {
        await delay(600);
      }
      if (scenario === "fail-then-retry" && attempts === 1) {
        throw new Error("无法连接初始服务器");
      }
      return "https://dns.alidns.com/dns-query";
    },
    async fetchConfig() {
      if (scenario !== "instant") {
        await delay(600);
      }
      if (scenario === "fail-then-skip") {
        throw new Error("获取加密配置超时");
      }
    },
    async verifyAndFinish() {
      if (scenario !== "instant") {
        await delay(600);
      }
      return readyStatus;
    },
    async useDirect() {
      await delay(50);
    },
    async setMode(mode) {
      return { ...readyStatus, mode };
    },
  };
}

mount(() => <ZaobiApp driver={createFixtureDriver()} />);
