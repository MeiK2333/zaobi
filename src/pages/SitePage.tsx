import { signal, View } from "nsh";
import { t } from "../core/i18n";
import type { MediaItem } from "../core/types";
import type { Site } from "../sites/registry";
import { getSource } from "../sources/registry";
import { Button, IconButton, PageHeading, Tab, Tabs } from "../ui";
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
  function renderSection(id: string) {
    return <DiscoverPage sourceId={id} active={props.active} onSelectMedia={props.onSelectMedia} />;
  }
  return (
    <View class="flex-1 w-full bg-background">
      <PageHeading
        title={props.site.name}
        start={<Button variant="ghost" size="lg" onPress={props.onBack}>{t("common.back")}</Button>}
        end={props.site.id === "pixiv" ? (
          <IconButton icon="settings" size="lg" accessibilityLabel={t("site.settings")} onPress={props.onSettings} />
        ) : undefined}
      />
      {ids.length > 1 ? (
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
      {renderSection(section())}
    </View>
  );
}
