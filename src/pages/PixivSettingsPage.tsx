import { Scroll, signal, View } from "nsh";
import { invalidatePixivSearch } from "../core/discoverStore";
import { t } from "../core/i18n";
import {
  IMAGE_SITES, SEARCH_SITES, pixivImageSite, pixivSearchSite,
  setPixivImageSite, setPixivSearchSite,
} from "../core/pixivSettings";
import { Button, Field, PageHeading, Select } from "../ui";

function option(value: string) {
  return { value, label: value === "official" ? t("site.official") : value };
}

/** Both sections share these two independent preferences. No implicit fallback. */
export function PixivSettingsPage(props: { onBack: () => void }) {
  const saving = signal(false);
  const failed = signal<"search" | "image" | null>(null);
  async function change(kind: "search" | "image", value: string | null) {
    if (!value || saving() || value === (kind === "search" ? pixivSearchSite() : pixivImageSite())) return;
    saving.set(true);
    failed.set(null);
    try {
      if (kind === "search") {
        await setPixivSearchSite(value);
      } else {
        await setPixivImageSite(value);
      }
      invalidatePixivSearch();
    } catch {
      failed.set(kind);
    } finally {
      saving.set(false);
    }
  }
  return (
    <Scroll class="flex-1 w-full bg-background">
      <View class="w-full max-w-xl self-center">
        <PageHeading title={t("site.settings")} start={<Button variant="ghost" size="lg" onPress={props.onBack}>{t("common.back")}</Button>} />
        <View class="mx-4 mb-4 gap-6">
          <Field label={t("site.search")} hint={t("site.searchHint")} error={failed() === "search" ? t("site.failed") : undefined}>
            <Select accessibilityLabel={t("site.search")} items={SEARCH_SITES.map(option)} value={pixivSearchSite()}
              disabled={saving()} onChange={({ value }) => void change("search", value)} />
          </Field>
          <Field label={t("site.image")} hint={t("site.imageHint")} error={failed() === "image" ? t("site.failed") : undefined}>
            <Select accessibilityLabel={t("site.image")} items={IMAGE_SITES.map(option)} value={pixivImageSite()}
              disabled={saving()} onChange={({ value }) => void change("image", value)} />
          </Field>
        </View>
      </View>
    </Scroll>
  );
}
