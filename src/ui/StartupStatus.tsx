import { Canvas, createAnimatedValue, effect, Text, token, View } from "nsh";

export interface StartupStatusProps {
  label: string;
  step: number;
  total: number;
  error?: string | null;
  onRetry?: () => void;
  onSkip?: () => void;
}

export function StartupStatus(props: StartupStatusProps) {
  const start = -Math.PI / 2;
  const turn = 2 * Math.PI;
  const end = createAnimatedValue(start);
  const progress = () => props.step / props.total;
  const percent = () => Math.round(progress() * 100);

  effect(() => {
    void end.timing(start + turn * progress(), { duration: 280 });
  });

  return (
    <View class="w-full max-w-xs px-6 gap-4">
      <View class="size-24 self-center items-center justify-center">
        <Canvas
          testID="startup-ring"
          class="absolute inset-0"
          role="progressbar"
          accessibilityLabel="启动进度"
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
        <Text class="text-lg font-semibold text-foreground">{`${percent()}%`}</Text>
      </View>
      <View class="items-center">
        <Text accessibilityLiveRegion="polite" class="text-base text-foreground">{props.label}</Text>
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
          <View class="flex-row justify-center gap-3">
            <View
              testID="startup-retry"
              onPress={props.onRetry}
              role="button"
              class="rounded-(--radius) bg-primary px-4 py-2 active:bg-primary/90"
            >
              <Text class="text-sm font-medium text-primary-foreground">重试</Text>
            </View>
            <View
              testID="startup-skip"
              onPress={props.onSkip}
              role="button"
              class="rounded-(--radius) bg-secondary px-4 py-2 active:bg-secondary/90"
            >
              <Text class="text-sm font-medium text-secondary-foreground">跳过</Text>
            </View>
          </View>
        </View>
      ) : null}
    </View>
  );
}
