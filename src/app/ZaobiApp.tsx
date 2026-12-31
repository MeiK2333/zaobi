import { cleanup, computed, effect, signal, Storage, View } from "nsh";
import { t } from "nsh/i18n";
import {
  type EchStartupDriver,
  type EchStatus,
  type NetworkMode,
  nativeEchDriver,
} from "../core/bridge";
import { loadSavedLocale } from "../core/i18n";
import { loadManhuabikaSession } from "../core/manhuabikaSession";
import { loadPixivSettings } from "../core/pixivSettings";
import { loadHomeSitePreferences, loadReaderSettings, refreshStore } from "../core/store";
import { loadSavedAppearance } from "../core/theme";
import { StartupStatus } from "../ui";
import { AppShell } from "./AppShell";

export const STARTUP_STAGE_KEYS = [
  "startup.stage.init",
  "startup.stage.connectBootstrap",
  "startup.stage.fetchConfig",
  "startup.stage.verifyConnection",
] as const;

export const DEFAULT_MIN_STAGE_MS = 320;
const NETWORK_MODE_KEY = "zaobi.networkMode";

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export interface ZaobiAppProps {
  driver?: EchStartupDriver;
  minStageMs?: number;
}

export function ZaobiApp(props: ZaobiAppProps = {}) {
  const driver = props.driver ?? nativeEchDriver;
  const minStageMs = props.minStageMs ?? DEFAULT_MIN_STAGE_MS;
  const step = signal(0);
  const error = signal<string | null>(null);
  const status = signal<EchStatus | null>(null);
  const preferencesReady = signal(false);
  const loading = computed(() => status() === null || !preferencesReady());
  const showShell = signal(false);
  let runId = 0;
  let targetMode: NetworkMode = "partial";
  let savedMode: string | null = null;

  function applyStatus(next: EchStatus) {
    status.set(next);
    if (savedMode === next.mode) return;
    savedMode = next.mode;
    void Storage.setItem(NETWORK_MODE_KEY, next.mode).catch(() => {
      // Keep the active connection even if the preference cannot be saved.
    });
  }

  effect(() => {
    if (loading() || showShell()) return;
    // Keep 100% readable even when reduced motion disables the ring animation.
    const timer = setTimeout(() => showShell.set(true), minStageMs);
    cleanup(() => clearTimeout(timer));
  });

  async function runStartup() {
    if (targetMode === "direct") return skipToDirect();
    const currentRun = ++runId;
    error.set(null);
    status.set(null);
    showShell.set(false);
    step.set(0);

    // 后台按真实速度连续执行 4 个阶段，不受前端最小展示时长阻塞。
    const stage0 = driver.init();
    const stage1 = stage0.then(() => driver.connectBootstrap());
    const stage2 = stage1.then((bootstrapDoh) => driver.fetchConfig(bootstrapDoh));
    const stage3 = stage2.then(() => driver.verifyAndFinish());
    const stagePromises: Array<Promise<unknown>> = [stage0, stage1, stage2, stage3];
    for (const promise of stagePromises) {
      void promise.catch(() => undefined);
    }

    try {
      for (let i = 0; i < stagePromises.length; i++) {
        step.set(i);
        const startedAt = Date.now();
        const result = await stagePromises[i];
        if (runId !== currentRun) return;

        const remaining = minStageMs - (Date.now() - startedAt);
        if (remaining > 0) {
          await sleep(remaining);
          if (runId !== currentRun) return;
        }

        if (i === stagePromises.length - 1) {
          let finalStatus = result as EchStatus;
          if (finalStatus.mode !== targetMode && driver.setMode) {
            finalStatus = await driver.setMode(targetMode);
            if (runId !== currentRun) return;
          }
          applyStatus(finalStatus);
        }
      }
    } catch (err) {
      if (runId !== currentRun) return;
      error.set(err instanceof Error ? err.message : String(err));
    }
  }

  async function skipToDirect() {
    targetMode = "direct";
    const currentRun = ++runId;
    error.set(null);
    try {
      await driver.useDirect();
      if (runId !== currentRun) return;
      applyStatus({
        mode: "direct",
        ready: true,
        configDomain: null,
        bootstrapDoh: null,
        cfCidrCount: 0,
        expiresAt: null,
      });
    } catch (err) {
      if (runId !== currentRun) return;
      error.set(err instanceof Error ? err.message : String(err));
    }
  }

  function enterOffline() {
    runId++;
    error.set(null);
    // Keep the user's saved network preference untouched while entering offline.
    status.set({
      mode: targetMode,
      ready: false,
      configDomain: null,
      bootstrapDoh: null,
      cfCidrCount: 0,
      expiresAt: null,
    });
    showShell.set(true);
  }

  async function selectNetworkMode(mode: NetworkMode) {
    targetMode = mode;
    if (mode === "direct") {
      await skipToDirect();
      return;
    }

    if (driver.setMode) {
      const currentRun = ++runId;
      try {
        const nextStatus = await driver.setMode(mode);
        if (runId !== currentRun) return;
        if (nextStatus.ready) {
          applyStatus(nextStatus);
          return;
        }
      } catch {
        // Fall through to full 4-stage bootstrap.
      }
      if (runId === currentRun) await runStartup();
      return;
    }

    const current = status();
    if (current && current.mode !== "direct") {
      applyStatus({ ...current, mode });
    } else {
      await runStartup();
    }
  }

  effect(() => {
    void loadSavedLocale();
    void loadSavedAppearance();
    const readerReady = loadReaderSettings().catch(() => undefined);
    const homeSitesReady = loadHomeSitePreferences().catch(() => undefined);
    void Promise.all([loadPixivSettings(), loadManhuabikaSession(), readerReady, homeSitesReady]).then(() =>
      preferencesReady.set(true),
    );
    void refreshStore(readerReady, homeSitesReady).catch(() => undefined);
    // Start after the effect's tracking phase; startup writes its own progress signals.
    const initialRun = runId;
    void Storage.getItem(NETWORK_MODE_KEY).catch(() => "partial").then((saved) => {
      if (runId !== initialRun) return;
      savedMode = saved;
      if (saved === "ech" || saved === "partial" || saved === "direct") targetMode = saved;
      return runStartup();
    });
    cleanup(() => { runId++; });
  });

  return (
    <View class="flex-1 pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] bg-background">
      {!showShell() ? (
        <View class="flex-1 items-center justify-center">
          <StartupStatus
            label={t(STARTUP_STAGE_KEYS[step()])}
            step={loading() ? step() : STARTUP_STAGE_KEYS.length}
            total={STARTUP_STAGE_KEYS.length}
            error={error()}
            onRetry={() => void runStartup()}
            onEnterOffline={enterOffline}
            onSkip={() => void skipToDirect()}
          />
        </View>
      ) : (
        <AppShell
          status={status()!}
          onSelectNetworkMode={(mode) => void selectNetworkMode(mode)}
        />
      )}
    </View>
  );
}
