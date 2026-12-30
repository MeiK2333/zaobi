import { Scroll, signal, Text, View } from "nsh";
import { t } from "../core/i18n";
import type { MediaKindFilter } from "../core/types";
import { Button, Empty } from "../ui";
import { MediaKindFilterBar } from "./DiscoverPage";

export interface LibraryPageProps {
  onGoDiscover: () => void;
}

export function LibraryPage(props: LibraryPageProps) {
  const kind = signal<MediaKindFilter>("all");

  return (
    <Scroll class="flex-1 w-full bg-background">
      <View class="w-full max-w-5xl self-center px-5 py-5 gap-4">
        <View class="flex-row flex-wrap items-center justify-between gap-3">
          <Text class="text-2xl font-semibold text-foreground">{t("library.title")}</Text>
          <MediaKindFilterBar value={kind()} onChange={(next) => kind.set(next)} testIDPrefix="library-filter" />
        </View>

        <Empty
          icon="bookmark"
          title={t("library.emptyTitle")}
          description={t("library.emptyDescription")}
          action={
            <Button testID="library-go-discover" variant="outline" onPress={props.onGoDiscover}>
              {t("library.goDiscover")}
            </Button>
          }
        />
      </View>
    </Scroll>
  );
}
