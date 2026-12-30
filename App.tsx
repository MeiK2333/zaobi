import { computed, mount, signal, Text, View } from "nsh";
import { StartupStatus } from "./src/ui/StartupStatus";

const stages = ["正在初始化…", "正在连接初始服务器…", "正在获取加密配置…", "正在测试加密连接…"];

function App() {
  const step = signal(0);
  // 只在启动结束时切换组件，保留阶段之间的圆环动画值。
  const loading = computed(() => step() < stages.length);
  // shortcut: 仅演示启动状态，接入服务后改由各任务完成事件推进。
  stages.forEach((_, i) => setTimeout(() => step.set(i + 1), (i + 1) * 600));

  return (
    <View class="flex-1 pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] items-center justify-center gap-4 bg-background">
      {loading() ? (
        <StartupStatus label={stages[step()]} step={step() + 1} total={stages.length} />
      ) : (
        <Counter />
      )}
    </View>
  );
}

function Counter() {
  const count = signal(0);
  return (
    <View class="items-center gap-4">
      <Text class="text-3xl font-semibold text-foreground">{count()}</Text>
      <View
        onPress={() => count.update((c) => c + 1)}
        role="button"
        class="rounded-(--radius) bg-primary px-5 py-3 active:bg-primary/90"
      >
        <Text class="text-lg text-primary-foreground">Tap</Text>
      </View>
    </View>
  );
}

mount(App);
