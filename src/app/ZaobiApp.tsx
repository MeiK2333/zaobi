import { computed, signal, Text, View } from "nsh";
import { t } from "nsh/i18n";
import { type EchStartupDriver, type EchStatus, nativeEchDriver } from "../core/bridge";
import { loadSavedLocale } from "../core/i18n";
import { loadSavedAppearance } from "../core/theme";
import { SpikePage } from "../pages/SpikePage";
import { Badge, Button, Gallery, StartupStatus } from "../ui";

export const STARTUP_STAGE_KEYS = [
  "startup.stage.init",
  "startup.stage.connectBootstrap",
  "startup.stage.fetchConfig",
  "startup.stage.verifyConnection",
] as const;

export const DEFAULT_MIN_STAGE_MS = 320;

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
  const loading = computed(() => status() === null);
  let runId = 0;

  async function runStartup() {
    const currentRun = ++runId;
    error.set(null);
    status.set(null);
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
          status.set(result as EchStatus);
        }
      }
    } catch (err) {
      if (runId !== currentRun) return;
      error.set(err instanceof Error ? err.message : String(err));
    }
  }

  async function skipToDirect() {
    const currentRun = ++runId;
    error.set(null);
    try {
      await driver.useDirect();
      if (runId !== currentRun) return;
      status.set({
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

  void loadSavedLocale();
  void loadSavedAppearance();
  void runStartup();

  return (
    <View class="flex-1 pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] items-center justify-center gap-4 bg-background">
      {loading() ? (
        <StartupStatus
          label={t(STARTUP_STAGE_KEYS[step()])}
          step={step() + 1}
          total={STARTUP_STAGE_KEYS.length}
          error={error()}
          onRetry={() => void runStartup()}
          onSkip={() => void skipToDirect()}
        />
      ) : (
        <MainPlaceholder status={status()!} />
      )}
    </View>
  );
}

function MainPlaceholder(props: { status: EchStatus }) {
  const count = signal(0);
  const activeTool = signal<"home" | "gallery" | "spike">("home");
  const isEch = () => props.status.mode === "ech";
  const modeLabel = () =>
    isEch()
      ? t("network.status.echReady", { count: props.status.cfCidrCount })
      : t("network.status.directMode");

  return (
    <View class="flex-1 w-full items-center justify-center">
      {activeTool() === "gallery" ? (
        <Gallery onClose={() => activeTool.set("home")} />
      ) : activeTool() === "spike" ? (
        <SpikePage onClose={() => activeTool.set("home")} />
      ) : (
        <View class="items-center gap-4">
          <Badge
            testID="network-mode"
            label={modeLabel()}
            tone={isEch() ? "success" : "warning"}
            icon={isEch() ? "shield-check" : "wifi-off"}
          />
          <Text class="text-3xl font-semibold text-foreground tabular-nums">{count()}</Text>
          <View class="flex-row flex-wrap items-center justify-center gap-3">
            <Button variant="primary" size="lg" onPress={() => count.update((c) => c + 1)}>
              Tap
            </Button>
            <Button
              testID="open-gallery"
              variant="outline"
              size="lg"
              onPress={() => activeTool.set("gallery")}
            >
              {t("common.openGallery")}
            </Button>
            <Button
              testID="open-spike"
              variant="outline"
              size="lg"
              onPress={() => activeTool.set("spike")}
            >
              {t("common.openSpike")}
            </Button>
          </View>
        </View>
      )}
    </View>
  );
}
