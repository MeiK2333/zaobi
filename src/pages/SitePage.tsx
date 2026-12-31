import { effect, platform, signal, View, windowSize } from "nsh";
import { invalidateDiscover } from "../core/discoverStore";
import { t } from "../core/i18n";
import { manhuabikaSession } from "../core/manhuabikaSession";
import type { MediaItem } from "../core/types";
import type { Site } from "../sites/registry";
import { getSource } from "../sources/registry";
import { Button, Empty, IconButton, PageHeading, Tab, Tabs } from "../ui";
import { DiscoverPage } from "./DiscoverPage";

/** A site opens at its first section; sections and browse state last while it stays in the stack. */
export function SitePage(props: {
  site: Site;
  active?: boolean;
  onBack: () => void;
  onSettings: () => void;
  onSelectMedia: (item: MediaItem) => void;
}) {
  const ids = props.site.sourceIds;
  const section = signal(ids[0]);
  const hasSettings = () => props.site.id === "pixiv" || props.site.id === "manhuabika";
  const settingsLabel = () =>
    props.site.id === "pixiv" ? t("site.settings") : t("manhuabika.settings");
  const manhuabikaLoginRequired = () =>
    props.site.id === "manhuabika" && manhuabikaSession() === null;
  effect(() => {
    if (!manhuabikaLoginRequired()) return;
    for (const id of ids) invalidateDiscover(id);
  });
  function renderSection(id: string) {
    return <DiscoverPage sourceId={id} active={props.active} onSelectMedia={props.onSelectMedia} />;
  }
  return (
    <View class="flex-1 w-full bg-background">
      <PageHeading
        title={props.site.name}
        onBack={props.onBack}
        end={hasSettings() ? (
          <IconButton
            icon="settings"
            size={platform.desktop ? "md" : "lg"}
            accessibilityLabel={settingsLabel()}
            onPress={props.onSettings}
          />
        ) : undefined}
      />
      {manhuabikaLoginRequired() ? (
        <Empty
          icon="lock"
          title={t("manhuabika.loginRequired")}
          description={t("manhuabika.loginRequiredHint")}
          action={
            <Button variant="primary" onPress={props.onSettings}>
              {t("manhuabika.loginAction")}
            </Button>
          }
        />
      ) : ids.length > 1 ? (
        <View
          class={`w-full max-w-5xl self-center pt-3 ${
            platform.desktop || windowSize().width >= 640 ? "px-6" : "px-4"
          }`}
        >
          <Tabs accessibilityLabel={t("site.sections")}>
            {ids.map((id) => (
              <Tab
                class="flex-1"
                label={t(`media.${getSource(id)!.kinds[0]}`)}
                selected={section() === id}
                onPress={() => { section.set(id); }}
              />
            ))}
          </Tabs>
        </View>
      ) : null}
      {manhuabikaLoginRequired() ? null : renderSection(section())}
    </View>
  );
}
