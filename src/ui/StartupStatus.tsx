import { Canvas, createAnimatedValue, effect, Text, token, View } from "nsh";

export function StartupStatus(props: { label: string; step: number; total: number }) {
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
      <Text class="text-center text-3xl font-semibold text-foreground">zaobi</Text>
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
      <View class="items-center gap-1">
        <Text accessibilityLiveRegion="polite" class="text-base text-foreground">{props.label}</Text>
        <Text class="text-sm text-muted-foreground">模拟启动 · {props.step} / {props.total}</Text>
      </View>
    </View>
  );
}
