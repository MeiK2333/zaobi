import { Scroll, signal, Text, View } from "nsh";
import { MediaCard } from "../components/MediaCard";
import { t } from "../core/i18n";
import type { MediaItem, NamedRef } from "../core/types";
import { getSource } from "../sources/registry";
import { Button, Empty, Spinner } from "../ui";

export interface AuthorTagPageProps {
  sourceId: string;
  mode: "author" | "tag";
  target: NamedRef;
  onBack: () => void;
  onSelectMedia: (item: MediaItem) => void;
}

export function AuthorTagPage(props: AuthorTagPageProps) {
  const items = signal<MediaItem[]>([]);
  const loading = signal(true);
  const error = signal<string | null>(null);
  const nextCursor = signal<string | undefined>(undefined);
  const hasNext = signal(false);
  let runId = 0;

  async function loadPage(cursor?: string) {
    const source = getSource(props.sourceId);
    const fetcher =
      props.mode === "author" ? source?.getAuthorWorks : source?.getTagWorks;
    if (!source || !fetcher) {
      error.set(t("reader.unsupportedSource"));
      loading.set(false);
      return;
    }

    const current = ++runId;
    loading.set(true);
    error.set(null);
    try {
      const key = props.target.id ?? props.target.name;
      const page = await fetcher(key, cursor);
      if (current !== runId) return;
      items.set(cursor ? [...items(), ...page.items] : page.items);
      hasNext.set(page.hasNext);
      nextCursor.set(page.nextCursor);
    } catch (err) {
      if (current !== runId) return;
      error.set(err instanceof Error ? err.message : String(err));
    } finally {
      if (current === runId) loading.set(false);
    }
  }

  void loadPage();

  return (
    <Scroll class="flex-1 w-full bg-background">
      <View class="w-full max-w-5xl self-center px-5 py-5 gap-4">
        <View class="flex-row items-center gap-3">
          <Button testID="author-tag-back" variant="outline" size="sm" onPress={props.onBack}>
            {t("common.back")}
          </Button>
          <Text class="text-xl font-semibold text-foreground">
            {props.mode === "tag" ? `#${props.target.name}` : props.target.name}
          </Text>
        </View>

        {loading() && items().length === 0 ? (
          <View class="items-center justify-center py-10 gap-2">
            <Spinner />
            <Text class="text-sm text-muted-foreground">{t("ui.spinner.loading")}</Text>
          </View>
        ) : error() && items().length === 0 ? (
          <Empty
            icon="alert-circle"
            title={t("reader.loadFailed")}
            description={error()!}
            action={
              <Button variant="outline" onPress={() => void loadPage()}>
                {t("startup.action.retry")}
              </Button>
            }
          />
        ) : items().length === 0 ? (
          <Empty icon="compass" title={t("discover.noResults")} description={props.target.name} />
        ) : (
          <View class="gap-4">
            <View class="flex-row flex-wrap gap-3">
              {items().map((item) => (
                <View class="w-44">
                  <MediaCard item={item} onPress={props.onSelectMedia} />
                </View>
              ))}
            </View>
            {hasNext() ? (
              <View class="items-center">
                <Button
                  variant="outline"
                  loading={loading()}
                  onPress={() => void loadPage(nextCursor())}
                >
                  {t("discover.loadMore")}
                </Button>
              </View>
            ) : null}
          </View>
        )}
      </View>
    </Scroll>
  );
}
