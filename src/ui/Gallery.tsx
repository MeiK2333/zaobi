import { type JSX, Scroll, signal, Text, View } from "nsh";
import { localePreference, setLocalePreference, t } from "../core/i18n";
import { appearancePreference, setAppearancePreference } from "../core/theme";
import { Button, IconButton } from "./Button";
import { Checkbox, Select, Switch } from "./Controls";
import { Badge, Empty, ListItem, PageContainer, PageHeading, Separator, Skeleton, SortableListItem, Spinner, Surface } from "./Display";
import { Field, Input, Textarea } from "./Input";
import { Dialog, Menu, MenuItem, MenuSeparator, Popover, Sheet, Submenu, Toast, Tooltip } from "./Overlays";
import { Tab, Tabs, Toggle, ToggleGroup } from "./Tabs";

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

  const mediaOptions = () => [
    { value: "all", label: t("gallery.control.mediaAll") },
    { value: "novel", label: t("gallery.control.mediaNovel") },
    { value: "manga", label: t("gallery.control.mediaManga") },
    { value: "illustration", label: t("gallery.control.mediaIllustration") },
  ];

  return (
    <View class="flex-1 w-full bg-background">
      <PageHeading
        title={t("gallery.title")}
        subtitle={t("gallery.subtitle")}
        width="narrow"
        onBack={props.onClose}
        backTestID="gallery-close"
      />
      <Scroll class="flex-1 w-full">
        <PageContainer width="narrow" class="gap-6">

        <Section title={t("gallery.section.language")}>
          <ToggleGroup accessibilityLabel={t("language.label")}>
            <Toggle
              testID="gallery-lang-system"
              label={t("language.system")}
              pressed={localePreference() === "system"}
              onChange={() => void setLocalePreference("system")}
            />
            <Toggle
              testID="gallery-lang-zh"
              label={t("language.zhCN")}
              pressed={localePreference() === "zh-CN"}
              onChange={() => void setLocalePreference("zh-CN")}
            />
            <Toggle
              testID="gallery-lang-en"
              label={t("language.en")}
              pressed={localePreference() === "en"}
              onChange={() => void setLocalePreference("en")}
            />
          </ToggleGroup>
        </Section>

        <Section title={t("gallery.section.appearance")}>
          <ToggleGroup accessibilityLabel={t("appearance.label")}>
            <Toggle
              testID="gallery-theme-system"
              label={t("appearance.system")}
              pressed={appearancePreference() === "system"}
              onChange={() => void setAppearancePreference("system")}
            />
            <Toggle
              testID="gallery-theme-light"
              label={t("appearance.light")}
              pressed={appearancePreference() === "light"}
              onChange={() => void setAppearancePreference("light")}
            />
            <Toggle
              testID="gallery-theme-dark"
              label={t("appearance.dark")}
              pressed={appearancePreference() === "dark"}
              onChange={() => void setAppearancePreference("dark")}
            />
          </ToggleGroup>
        </Section>

        <Section title={t("gallery.section.buttons")}>
          <View class="flex-row flex-wrap gap-2">
            <Button variant="primary">{t("gallery.button.primary")}</Button>
            <Button variant="secondary">{t("gallery.button.secondary")}</Button>
            <Button variant="outline" leadingIcon="refresh-cw">
              {t("gallery.button.refresh")}
            </Button>
            <Button variant="ghost" leadingIcon="search">
              {t("gallery.button.search")}
            </Button>
            <Button variant="destructive" leadingIcon="trash">
              {t("gallery.button.delete")}
            </Button>
          </View>
          <View class="flex-row flex-wrap items-center gap-2">
            <Button size="sm" variant="outline">
              {t("gallery.button.small")}
            </Button>
            <Button size="md" variant="outline">
              {t("gallery.button.default")}
            </Button>
            <Button size="lg" variant="outline">
              {t("gallery.button.large")}
            </Button>
            <Button variant="primary" loading>
              {t("gallery.button.saving")}
            </Button>
            <Button variant="secondary" disabled>
              {t("gallery.button.disabled")}
            </Button>
            <IconButton
              icon="settings"
              variant="outline"
              accessibilityLabel={t("gallery.button.openSettings")}
              tooltip={<Tooltip text={t("gallery.button.settingsTooltip")} />}
            />
          </View>
        </Section>

        <Section title={t("gallery.section.inputs")}>
          <Field label={t("gallery.input.searchLabel")} hint={t("gallery.input.searchHint")}>
            <Input
              testID="gallery-input"
              value={query()}
              placeholder={t("gallery.input.searchPlaceholder")}
              onChange={(e) => query.set(e.value)}
            />
          </Field>
          <Field
            label={t("gallery.input.bootstrapLabel")}
            error={t("gallery.input.bootstrapError")}
            required
          >
            <Input defaultValue="http://invalid" invalid />
          </Field>
          <Field label={t("gallery.input.notesLabel")}>
            <Textarea placeholder={t("gallery.input.notesPlaceholder")} rows={2} />
          </Field>
        </Section>

        <Section title={t("gallery.section.controls")}>
          <View class="gap-3">
            <Checkbox
              testID="gallery-checkbox"
              checked={checked()}
              label={t("gallery.control.preloadNext")}
              onChange={(e) => checked.set(e.checked)}
            />
            <Checkbox indeterminate label={t("gallery.control.indeterminate")} />
            <Switch
              testID="gallery-switch"
              checked={switchOn()}
              label={t("gallery.control.enableEch")}
              onChange={(e) => switchOn.set(e.checked)}
            />
            <Select
              testID="gallery-select"
              items={mediaOptions()}
              value={selectedKind()}
              accessibilityLabel={t("gallery.control.mediaType")}
              onChange={(e) => selectedKind.set(e.value)}
            />
          </View>
        </Section>

        <Section title={t("gallery.section.tabs")}>
          <Tabs variant="pill" accessibilityLabel={t("gallery.tab.mainViews")}>
            <Tab
              testID="gallery-tab-discover"
              label={t("gallery.tab.discover")}
              selected={activeTab() === "discover"}
              onPress={() => activeTab.set("discover")}
            />
            <Tab
              testID="gallery-tab-library"
              label={t("gallery.tab.library")}
              selected={activeTab() === "library"}
              onPress={() => activeTab.set("library")}
            />
            <Tab
              testID="gallery-tab-history"
              label={t("gallery.tab.history")}
              selected={activeTab() === "history"}
              onPress={() => activeTab.set("history")}
            />
          </Tabs>
          <Tabs variant="underline" accessibilityLabel={t("gallery.tab.underlineGroup")}>
            <Tab
              label={t("gallery.tab.all")}
              selected={activeTab() === "discover"}
              onPress={() => activeTab.set("discover")}
            />
            <Tab
              label={t("gallery.tab.cached")}
              selected={activeTab() === "library"}
              onPress={() => activeTab.set("library")}
            />
          </Tabs>
          <Tabs accessibilityLabel={t("gallery.tab.iconGroup")}>
            <Tab
              icon="compass"
              label={t("gallery.tab.discover")}
              selected={activeTab() === "discover"}
              onPress={() => activeTab.set("discover")}
            />
            <Tab
              icon="bookmark"
              label={t("gallery.tab.library")}
              selected={activeTab() === "library"}
              onPress={() => activeTab.set("library")}
            />
            <Tab
              icon="clock"
              label={t("gallery.tab.history")}
              selected={activeTab() === "history"}
              onPress={() => activeTab.set("history")}
            />
          </Tabs>
          <ToggleGroup accessibilityLabel={t("gallery.tab.readingPrefs")}>
            <Toggle
              label={t("gallery.tab.webtoon")}
              pressed={filterBold()}
              onChange={(e) => filterBold.set(e.pressed)}
            />
            <Toggle
              label={t("gallery.tab.compactGrid")}
              pressed={filterCompact()}
              onChange={(e) => filterCompact.set(e.pressed)}
            />
          </ToggleGroup>
        </Section>

        <Section title={t("gallery.section.overlays")}>
          <View class="flex-row flex-wrap gap-2">
            <Menu
              trigger={
                <Button variant="outline" trailingIcon="chevron-down">
                  {t("gallery.overlay.menu")}
                </Button>
              }
            >
              <MenuItem label={t("gallery.overlay.refreshList")} icon="refresh-cw" />
              <Submenu label={t("gallery.overlay.sortBy")}>
                <MenuItem label={t("gallery.overlay.sortRecent")} checked />
                <MenuItem label={t("gallery.overlay.sortTitle")} checked={false} />
              </Submenu>
              <MenuSeparator />
              <MenuItem label={t("gallery.overlay.clearCache")} icon="trash" destructive />
            </Menu>

            <Popover trigger={<Button variant="outline">{t("gallery.overlay.popover")}</Button>}>
              <View class="gap-1 max-w-xs">
                <Text class="text-sm font-medium text-popover-foreground">
                  {t("gallery.overlay.networkTitle")}
                </Text>
                <Text class="text-xs text-muted-foreground">
                  {t("gallery.overlay.networkBody")}
                </Text>
              </View>
            </Popover>

            <Button
              testID="gallery-open-dialog"
              variant="outline"
              onPress={() => dialogOpen.set(true)}
            >
              {t("gallery.overlay.openDialog")}
            </Button>

            <Button
              testID="gallery-open-sheet"
              variant="outline"
              onPress={() => sheetOpen.set(true)}
            >
              {t("gallery.overlay.openSheet")}
            </Button>
          </View>

          <Toast
            title={t("gallery.overlay.toastTitle")}
            description={t("gallery.overlay.toastDescription")}
            tone="success"
            action={{ label: t("home.undo"), onPress: () => undefined }}
          />
        </Section>

        <Section title={t("gallery.section.display")}>
          <View class="flex-row flex-wrap gap-2">
            <Badge label={t("gallery.display.badgeNeutral")} tone="neutral" />
            <Badge label={t("gallery.display.badgePrimary")} tone="primary" icon="compass" />
            <Badge label={t("gallery.display.badgeSuccess")} tone="success" icon="shield-check" />
            <Badge label={t("gallery.display.badgeWarning")} tone="warning" icon="wifi-off" />
            <Badge
              label={t("gallery.display.badgeDestructive")}
              tone="destructive"
              icon="alert-circle"
            />
          </View>
          <Separator />
          <View class="gap-1">
            <PageHeading title={t("site.title")} />
            <ListItem variant="entry" leadingIcon="image" title="Pixiv" subtitle={t("media.illustration")} onPress={() => undefined} />
            <ListItem
              leadingIcon="book-open"
              title={t("gallery.display.sampleManga")}
              subtitle={t("gallery.display.sampleMangaSubtitle")}
              trailingText="12/48"
              selected
              onPress={() => undefined}
            />
            <ListItem
              leadingIcon="image"
              title={t("gallery.display.sampleIllustration")}
              subtitle={t("gallery.display.sampleIllustrationSubtitle")}
              trailingText={t("gallery.display.cachedTag")}
              onPress={() => undefined}
            />
            <SortableListItem
              itemId="gallery-sample"
              dragGroup="gallery"
              leadingIcon="image"
              title="Pixiv"
              subtitle={t("media.illustration")}
              endAction={
                <>
                  <IconButton icon="arrow-up" size="sm" accessibilityLabel={t("home.moveUp", { name: "Pixiv" })} />
                  <IconButton icon="arrow-down" size="sm" accessibilityLabel={t("home.moveDown", { name: "Pixiv" })} />
                  <Switch checked accessibilityLabel={t("home.toggleVisibility", { name: "Pixiv" })} />
                </>
              }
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
            title={t("gallery.display.emptyTitle")}
            description={t("gallery.display.emptyDescription")}
            action={
              <Button variant="outline" size="sm">
                {t("gallery.display.goDiscover")}
              </Button>
            }
          />
        </Section>
        </PageContainer>
      </Scroll>

      <Dialog
        testID="gallery-dialog"
        open={dialogOpen()}
        title={t("gallery.dialog.clearCacheTitle")}
        description={t("gallery.dialog.clearCacheDescription")}
        role="alertdialog"
        onOpenChange={(e) => dialogOpen.set(e.open)}
        footer={
          <>
            <Button variant="ghost" onPress={() => dialogOpen.set(false)}>
              {t("common.cancel")}
            </Button>
            <Button
              testID="gallery-dialog-confirm"
              variant="destructive"
              onPress={() => dialogOpen.set(false)}
            >
              {t("gallery.dialog.clearAction")}
            </Button>
          </>
        }
      />

      <Sheet
        testID="gallery-sheet"
        open={sheetOpen()}
        title={t("gallery.sheet.readerSettingsTitle")}
        onOpenChange={(e) => sheetOpen.set(e.open)}
      >
        <Text class="text-sm text-muted-foreground">
          {t("gallery.sheet.readerSettingsDescription")}
        </Text>
        <Button variant="primary" onPress={() => sheetOpen.set(false)}>
          {t("common.done")}
        </Button>
      </Sheet>
    </View>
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
