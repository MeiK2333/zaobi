import { Canvas, createAnimatedValue, effect, Text, token, View } from "nsh";
import { t } from "nsh/i18n";
import { Button } from "./Button";
import { MOTION, motionDuration } from "./motion";

export interface StartupStatusProps {
  label: string;
  step: number;
  total: number;
  error?: string | null;
  onRetry?: () => void;
  onSkip?: () => void;
  onEnterOffline?: () => void;
}

export function StartupStatus(props: StartupStatusProps) {
  const start = -Math.PI / 2;
  const turn = 2 * Math.PI;
  const end = createAnimatedValue(start);
  const progress = () => props.step / props.total;
  const percent = () => Math.round(progress() * 100);

  effect(() => {
    void end.timing(start + turn * progress(), { duration: motionDuration(MOTION.progress) });
  });

  return (
    <View class="w-full max-w-xs px-6 gap-4">
      <View class="size-24 self-center items-center justify-center">
        <Canvas
          testID="startup-ring"
          class="absolute inset-0"
          role="progressbar"
          accessibilityLabel={t("startup.progressLabel")}
          accessibilityValue={{ min: 0, max: 100, now: percent() }}
          draw={(ctx, { width, height }) => {
            const x = width / 2;
            const y = height / 2;
            ctx.lineWidth = 6;
            const radius = Math.min(x, y) - 3;
            ctx.strokeStyle = token("primary");
            ctx.globalAlpha = 0.15;
            ctx.beginPath();
            ctx.arc(x, y, radius, 0, turn);
            ctx.stroke();
            ctx.globalAlpha = 1;
            ctx.beginPath();
            ctx.arc(x, y, radius, start, end);
            ctx.stroke();
          }}
        />
        <Text class="text-lg font-semibold text-foreground tabular-nums">{`${percent()}%`}</Text>
      </View>
      <View class="items-center">
        <Text accessibilityLiveRegion="polite" class="text-base text-foreground">
          {props.label}
        </Text>
      </View>
      {props.error ? (
        <View class="gap-3 pt-1">
          <Text
            testID="startup-error"
            accessibilityLiveRegion="assertive"
            class="text-center text-sm text-destructive"
          >
            {props.error}
          </Text>
          <View class="flex-row flex-wrap justify-center gap-3">
            <Button
              testID="startup-retry"
              variant="primary"
              leadingIcon="refresh-cw"
              onPress={props.onRetry}
            >
              {t("startup.action.retry")}
            </Button>
            {props.onEnterOffline ? (
              <Button
                testID="startup-offline"
                variant="outline"
                leadingIcon="wifi-off"
                onPress={props.onEnterOffline}
              >
                {t("startup.action.enterOffline")}
              </Button>
            ) : null}
            <Button testID="startup-skip" variant="secondary" onPress={props.onSkip}>
              {t("startup.action.skip")}
            </Button>
          </View>
        </View>
      ) : null}
    </View>
  );
}
