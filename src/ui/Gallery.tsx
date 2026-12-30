import { type JSX, Scroll, signal, Text, View } from "nsh";
import { Button, IconButton } from "./Button";
import { Checkbox, Select, Switch } from "./Controls";
import { Badge, Empty, ListItem, Separator, Skeleton, Spinner, Surface } from "./Display";
import { Field, Input, Textarea } from "./Input";
import { Dialog, Menu, MenuItem, MenuSeparator, Popover, Sheet, Submenu, Toast, Tooltip } from "./Overlays";
import { Tab, Tabs, Toggle, ToggleGroup } from "./Tabs";

const MEDIA_OPTIONS = [
  { value: "all", label: "全部" },
  { value: "novel", label: "小说" },
  { value: "manga", label: "漫画" },
  { value: "illustration", label: "插画" },
] as const;

export interface GalleryProps {
  onClose?: () => void;
}

export function Gallery(props: GalleryProps = {}) {
  const checked = signal(true);
  const switchOn = signal(true);
  const selectedKind = signal<string | null>("manga");
  const activeTab = signal("discover");
  const filterBold = signal(true);
  const filterCompact = signal(false);
  const dialogOpen = signal(false);
  const sheetOpen = signal(false);
  const query = signal("");

  return (
    <Scroll class="flex-1 w-full bg-background">
      <View class="w-full max-w-2xl self-center px-5 py-6 gap-6">
        <View class="flex-row items-center justify-between gap-3">
          <View class="gap-0.5">
            <Text class="text-2xl font-semibold text-foreground">UI 组件库</Text>
            <Text class="text-sm text-muted-foreground">zaobi 设计系统评审页</Text>
          </View>
          {props.onClose ? (
            <Button testID="gallery-close" variant="outline" size="sm" onPress={props.onClose}>
              返回
            </Button>
          ) : null}
        </View>

        <Section title="按钮与图标按钮">
          <View class="flex-row flex-wrap gap-2">
            <Button variant="primary">主操作</Button>
            <Button variant="secondary">次级操作</Button>
            <Button variant="outline" leadingIcon="refresh-cw">
              刷新
            </Button>
            <Button variant="ghost" leadingIcon="search">
              搜索
            </Button>
            <Button variant="destructive" leadingIcon="trash">
              删除
            </Button>
          </View>
          <View class="flex-row flex-wrap items-center gap-2">
            <Button size="sm" variant="outline">
              小号
            </Button>
            <Button size="md" variant="outline">
              默认
            </Button>
            <Button size="lg" variant="outline">
              大号
            </Button>
            <Button variant="primary" loading>
              保存中
            </Button>
            <Button variant="secondary" disabled>
              禁用
            </Button>
            <IconButton
              icon="settings"
              variant="outline"
              accessibilityLabel="打开设置"
              tooltip={<Tooltip text="设置" />}
            />
          </View>
        </Section>

        <Section title="输入与表单字段">
          <Field label="搜索作品" hint="支持标题、作者或标签">
            <Input
              testID="gallery-input"
              value={query()}
              placeholder="输入关键词…"
              onChange={(e) => query.set(e.value)}
            />
          </Field>
          <Field label="引导 DoH 地址" error="必须使用 https:// 开头的有效地址" required>
            <Input defaultValue="http://invalid" invalid />
          </Field>
          <Field label="备注">
            <Textarea placeholder="多行文本输入…" rows={2} />
          </Field>
        </Section>

        <Section title="开关、复选框与选择器">
          <View class="gap-3">
            <Checkbox
              testID="gallery-checkbox"
              checked={checked()}
              label="自动预加载下一话"
              onChange={(e) => checked.set(e.checked)}
            />
            <Checkbox indeterminate label="部分选中状态" />
            <Switch
              testID="gallery-switch"
              checked={switchOn()}
              label="启用加密连接（DoH + ECH）"
              onChange={(e) => switchOn.set(e.checked)}
            />
            <Select
              testID="gallery-select"
              items={MEDIA_OPTIONS}
              value={selectedKind()}
              accessibilityLabel="内容类型"
              onChange={(e) => selectedKind.set(e.value)}
            />
          </View>
        </Section>

        <Section title="标签页与切换组">
          <Tabs variant="pill" accessibilityLabel="主视图">
            <Tab
              testID="gallery-tab-discover"
              label="发现"
              selected={activeTab() === "discover"}
              onPress={() => activeTab.set("discover")}
            />
            <Tab
              testID="gallery-tab-library"
              label="书架"
              selected={activeTab() === "library"}
              onPress={() => activeTab.set("library")}
            />
            <Tab
              testID="gallery-tab-history"
              label="历史"
              selected={activeTab() === "history"}
              onPress={() => activeTab.set("history")}
            />
          </Tabs>
          <Tabs variant="underline" accessibilityLabel="下划线标签">
            <Tab
              label="全部"
              selected={activeTab() === "discover"}
              onPress={() => activeTab.set("discover")}
            />
            <Tab
              label="已缓存"
              selected={activeTab() === "library"}
              onPress={() => activeTab.set("library")}
            />
          </Tabs>
          <ToggleGroup accessibilityLabel="阅读偏好">
            <Toggle
              label="条漫"
              pressed={filterBold()}
              onChange={(e) => filterBold.set(e.pressed)}
            />
            <Toggle
              label="紧凑网格"
              pressed={filterCompact()}
              onChange={(e) => filterCompact.set(e.pressed)}
            />
          </ToggleGroup>
        </Section>

        <Section title="浮层、菜单与反馈">
          <View class="flex-row flex-wrap gap-2">
            <Menu
              trigger={
                <Button variant="outline" trailingIcon="chevron-down">
                  菜单
                </Button>
              }
            >
              <MenuItem label="刷新列表" icon="refresh-cw" />
              <Submenu label="排序方式">
                <MenuItem label="最近更新" checked />
                <MenuItem label="标题排序" checked={false} />
              </Submenu>
              <MenuSeparator />
              <MenuItem label="清空缓存" icon="trash" destructive />
            </Menu>

            <Popover trigger={<Button variant="outline">气泡卡片</Button>}>
              <View class="gap-1 max-w-xs">
                <Text class="text-sm font-medium text-popover-foreground">网络状态</Text>
                <Text class="text-xs text-muted-foreground">
                  当前通过 DoH + ECH 解析并连接目标站点。
                </Text>
              </View>
            </Popover>

            <Button
              testID="gallery-open-dialog"
              variant="outline"
              onPress={() => dialogOpen.set(true)}
            >
              打开对话框…
            </Button>

            <Button
              testID="gallery-open-sheet"
              variant="outline"
              onPress={() => sheetOpen.set(true)}
            >
              打开抽屉…
            </Button>
          </View>

          <Toast title="已保存至书架" description="后续可在书架中离线阅读" tone="success" />
        </Section>

        <Section title="列表、徽标与状态占位">
          <View class="flex-row flex-wrap gap-2">
            <Badge label="默认" tone="neutral" />
            <Badge label="主要" tone="primary" icon="compass" />
            <Badge label="加密连接" tone="success" icon="shield-check" />
            <Badge label="直连模式" tone="warning" icon="wifi-off" />
            <Badge label="连接失败" tone="destructive" icon="alert-circle" />
          </View>
          <Separator />
          <View class="gap-1">
            <ListItem
              leadingIcon="book-open"
              title="示例漫画作品"
              subtitle="第 12 话 · 2 分钟前"
              trailingText="12/48"
              selected
              onPress={() => undefined}
            />
            <ListItem
              leadingIcon="image"
              title="插画合集"
              subtitle="8 张原图"
              trailingText="已缓存"
              onPress={() => undefined}
            />
          </View>
          <Separator />
          <View class="flex-row items-center gap-3">
            <Spinner size="md" />
            <View class="flex-1 gap-2">
              <Skeleton class="h-4 w-2/3" />
              <Skeleton class="h-3 w-1/2" />
            </View>
          </View>
          <Empty
            icon="bookmark"
            title="书架为空"
            description="在发现页浏览并将喜欢的作品加入书架。"
            action={<Button variant="outline" size="sm">去发现</Button>}
          />
        </Section>
      </View>

      <Dialog
        testID="gallery-dialog"
        open={dialogOpen()}
        title="清除图片缓存？"
        description="将释放本地缓存目录中的所有预览图，离线下载的章节不受影响。"
        role="alertdialog"
        onOpenChange={(e) => dialogOpen.set(e.open)}
        footer={
          <>
            <Button variant="ghost" onPress={() => dialogOpen.set(false)}>
              取消
            </Button>
            <Button
              testID="gallery-dialog-confirm"
              variant="destructive"
              onPress={() => dialogOpen.set(false)}
            >
              清除
            </Button>
          </>
        }
      />

      <Sheet
        testID="gallery-sheet"
        open={sheetOpen()}
        title="阅读设置"
        onOpenChange={(e) => sheetOpen.set(e.open)}
      >
        <Text class="text-sm text-muted-foreground">可在此调整阅读方向、缩放模式与排版。</Text>
        <Button variant="primary" onPress={() => sheetOpen.set(false)}>
          完成
        </Button>
      </Sheet>
    </Scroll>
  );
}

function Section(props: { title: string; children?: JSX.Element }) {
  return (
    <Surface variant="card" class="gap-3">
      <Text class="text-sm font-semibold text-foreground">{props.title}</Text>
      {props.children}
    </Surface>
  );
}
