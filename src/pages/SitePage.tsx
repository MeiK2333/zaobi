import { effect, signal, View } from "nsh";
import { invalidateDiscover } from "../core/discoverStore";
import { t } from "../core/i18n";
import { manhuabikaSession } from "../core/manhuabikaSession";
import type { MediaItem } from "../core/types";
import type { Site } from "../sites/registry";
import { getSource } from "../sources/registry";
import { Button, Empty, IconButton, PageHeading, Tab, Tabs } from "../ui";
import { DiscoverPage } from "./DiscoverPage";

/** Only the last section survives leaving a site; the browse store owns its results. */
export function SitePage(props: {
  site: Site;
  active?: boolean;
  initialSection?: string;
  onSectionChange: (id: string) => void;
  onBack: () => void;
  onSettings: () => void;
  onSelectMedia: (item: MediaItem) => void;
}) {
  const ids = props.site.sourceIds;
  const section = signal(props.initialSection ?? ids[0]);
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
        start={<Button variant="ghost" size="lg" onPress={props.onBack}>{t("common.back")}</Button>}
        end={hasSettings() ? (
          <IconButton icon="settings" size="lg" accessibilityLabel={settingsLabel()} onPress={props.onSettings} />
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
        <Tabs accessibilityLabel={t("site.sections")} class="mx-4">
          {ids.map((id) => (
            <Tab
              class="flex-1"
              label={t(`media.${getSource(id)!.kinds[0]}`)}
              selected={section() === id}
              onPress={() => { section.set(id); props.onSectionChange(id); }}
            />
          ))}
        </Tabs>
      ) : null}
      {manhuabikaLoginRequired() ? null : renderSection(section())}
    </View>
  );
}
