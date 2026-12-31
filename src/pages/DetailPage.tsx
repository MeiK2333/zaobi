import { computed, List, Scroll, signal, Text, View, windowSize } from "nsh";
import { AdultContentNotice } from "../components/AdultContentNotice";
import { CachedImage } from "../components/CachedImage";
import { confirmAdultContent, isAdultContentConfirmed } from "../core/adultContent";
import { ImageCache } from "../core/bridge";
import { requestErrorCode, requestErrorMessage } from "../core/errors";
import { t } from "../core/i18n";
import {
  enqueueDownloadTask,
  findHistoryForMedia,
  isMediaInLibrary,
  toggleLibraryItem,
} from "../core/store";
import type { Chapter, ImageAsset, MediaItem, NamedRef } from "../core/types";
import { getSource } from "../sources/registry";
import { rewritePixivImageUrl } from "../sources/pixivImage";
import { ADULT_CONTENT_CONFIRMATION } from "../sources/types";
import { Badge, Button, Empty, ListItem, Separator, Spinner, Surface } from "../ui";

export interface DetailPageProps {
  item: MediaItem;
  onBack: () => void;
  onOpenMangaReader: (
    item: MediaItem, chapters: Chapter[], chapterIndex: number, initialPage?: number, initialFraction?: number,
  ) => void;
  onOpenIllustrationViewer: (item: MediaItem, images: ImageAsset[], initialIndex: number) => void;
  onOpenNovelReader?: (
    item: MediaItem,
    chapters: Chapter[],
    chapterIndex: number,
    initialBlockIndex?: number,
    initialCharOffset?: number,
    initialScrollY?: number,
  ) => void;
  onOpenAuthor: (sourceId: string, author: NamedRef) => void;
  onOpenTag: (sourceId: string, tag: NamedRef) => void;
}

export function DetailPage(props: DetailPageProps) {
  const detailItem = signal<MediaItem>(props.item);
  const chapters = signal<Chapter[]>([]);
  const images = signal<ImageAsset[]>([]);
  const loading = signal(true);
  const error = signal<{ message: string; code?: string } | null>(null);
  const downloadNotice = signal<string | null>(null);
  const source = computed(() => getSource(detailItem().sourceId));
  const adultConfirmationRequired = computed(() => error()?.code === ADULT_CONTENT_CONFIRMATION);
  let runId = 0;

  async function loadDetail() {
    const source = getSource(props.item.sourceId);
    if (!source) {
      loading.set(false);
      return;
    }
    const current = ++runId;
    loading.set(true);
    error.set(null);
    try {
      const result = await source.getDetail(props.item.externalId, {
        adultContentConfirmed: isAdultContentConfirmed(detailItem().id),
      });
      if (current !== runId) return;
      detailItem.set(result.item);
      chapters.set(result.chapters ?? []);
      images.set(result.images ?? []);
    } catch (err) {
      if (current !== runId) return;
      const code = requestErrorCode(err);
      error.set({
        message: requestErrorMessage(err),
        code,
      });
    } finally {
      if (current === runId) loading.set(false);
    }
  }

  function handleConfirmAdultContent() {
    confirmAdultContent(detailItem().id);
    void loadDetail();
  }

  async function handleDownloadChapter(chapter: Chapter) {
    const source = getSource(detailItem().sourceId);
    if (!source?.getMangaPages) return;
    downloadNotice.set(null);
    try {
      const pages = await source.getMangaPages(chapter.externalId);
      await enqueueDownloadTask({
        id: chapter.id,
        mediaId: detailItem().id,
        kind: detailItem().kind,
        title: `${detailItem().title} · ${chapter.title}`,
        assets: pages.map((p, idx) => ({
          url: p.url,
          referer: p.referer ?? detailItem().coverReferer,
          fileName: `${String(idx + 1).padStart(4, "0")}.jpg`,
        })),
      });
      downloadNotice.set(t("detail.downloadQueued", { title: chapter.title }));
    } catch (err) {
      error.set({
        message: requestErrorMessage(err),
        code: requestErrorCode(err),
      });
    }
  }

  async function handleDownloadIllustration() {
    const imgs = images();
    if (imgs.length === 0) return;
    downloadNotice.set(null);
    try {
      await enqueueDownloadTask({
        id: detailItem().id,
        mediaId: detailItem().id,
        kind: "illustration",
        title: detailItem().title,
        assets: imgs.map((img, idx) => ({
          url: rewritePixivImageUrl(img.originalUrl ?? img.url),
          referer: img.referer ?? detailItem().coverReferer,
          fileName: `${String(idx + 1).padStart(3, "0")}.jpg`,
        })),
      });
      downloadNotice.set(t("detail.downloadQueued", { title: detailItem().title }));
    } catch (err) {
      error.set({
        message: requestErrorMessage(err),
        code: requestErrorCode(err),
      });
    }
  }

  function startReading() {
    const item = detailItem();
    const history = findHistoryForMedia(item.id);
    if (item.kind === "illustration") {
      const idx = history?.position.kind === "illustration" ? history.position.index : 0;
      props.onOpenIllustrationViewer(item, images(), idx);
      return;
    }
    const list = chapters();
    if (list.length === 0) return;
    // A Pixiv search result identifies a single work, even when it belongs to a series.
    let chIdx = item.sourceId === "pixiv-novel"
      ? Math.max(0, list.findIndex((chapter) => chapter.externalId === item.externalId))
      : 0;
    if (history?.chapterId) {
      const found = list.findIndex((c) => c.id === history.chapterId);
      if (found >= 0) chIdx = found;
    }
    if (item.kind === "novel" && props.onOpenNovelReader) {
      const resume =
        history?.position.kind === "novel" && (!history.chapterId || history.chapterId === list[chIdx].id)
          ? history.position
          : undefined;
      props.onOpenNovelReader(
        item,
        list,
        chIdx,
        resume?.blockIndex ?? 0,
        resume?.charOffset ?? 0,
        resume?.scrollY ?? 0,
      );
      return;
    }
    const resume = history?.position.kind === "manga" && (!history.chapterId || history.chapterId === list[chIdx].id)
      ? history.position : undefined;
    const fraction = resume?.fraction ?? 0;
    props.onOpenMangaReader(item, list, chIdx, resume?.page ?? 0,
      Number.isFinite(fraction) ? Math.max(0, Math.min(fraction, 1)) : 0);
  }

  const saved = () => isMediaInLibrary(detailItem().id);
  const hasHistory = () => Boolean(findHistoryForMedia(detailItem().id));

  const imageColumns = () => {
    const winW = windowSize().width;
    const contentW = Math.min(winW, 896) - 40;
    if (contentW < 420) return 2;
    if (contentW < 640) return 3;
    return 4;
  };

  const imageRows = () => {
    const cols = imageColumns();
    const list = images();
    const rows: Array<Array<{ img: ImageAsset; idx: number } | null>> = [];
    for (let i = 0; i < list.length; i += cols) {
      const row: Array<{ img: ImageAsset; idx: number } | null> = list
        .slice(i, i + cols)
        .map((img, offset) => ({ img, idx: i + offset }));
      while (row.length < cols) row.push(null);
      rows.push(row);
    }
    return rows;
  };

  void loadDetail();

  return (
    <Scroll class="flex-1 w-full bg-background">
      <View class="w-full max-w-4xl self-center px-5 py-5 gap-5">
        <View class="flex-row items-center justify-between gap-3">
          <Button testID="detail-back" variant="outline" size="sm" onPress={props.onBack}>
            {t("common.back")}
          </Button>
          <Badge label={t(`media.${detailItem().kind}`)} tone="primary" />
        </View>

        <Surface variant="card" class="flex-row flex-wrap gap-4">
          <CachedImage
            url={detailItem().coverUrl}
            referer={detailItem().coverReferer}
            class="w-32 h-44 rounded-md"
            objectFit="cover"
          />
          <View class="flex-1 min-w-52 gap-2.5">
            <Text class="text-xl font-semibold text-foreground">{detailItem().title}</Text>

            {detailItem().authors.length > 0 ? (
              source()?.getAuthorWorks ? (
                <View class="flex-row flex-wrap items-center gap-1.5">
                  {detailItem().authors.map((author) => (
                    <Button
                      variant="secondary"
                      size="sm"
                      onPress={() => props.onOpenAuthor(detailItem().sourceId, author)}
                    >
                      {author.name}
                    </Button>
                  ))}
                </View>
              ) : (
                <Text class="text-sm text-muted-foreground">
                  {detailItem().authors.map((author) => author.name).join(" / ")}
                </Text>
              )
            ) : null}

            {detailItem().tags.length > 0 ? (
              source()?.getTagWorks ? (
                <View class="flex-row flex-wrap items-center gap-1.5">
                  {detailItem().tags.slice(0, 8).map((tag) => (
                    <Button
                      variant="ghost"
                      size="sm"
                      onPress={() => props.onOpenTag(detailItem().sourceId, tag)}
                    >
                      {`#${tag.name}`}
                    </Button>
                  ))}
                </View>
              ) : (
                <Text class="text-sm text-muted-foreground">
                  {detailItem().tags
                    .slice(0, 8)
                    .map((tag) => `#${tag.name}`)
                    .join(" ")}
                </Text>
              )
            ) : null}

            <View class="flex-row flex-wrap items-center gap-2 pt-1">
              <Button
                testID="detail-start-reading"
                variant="primary"
                disabled={
                  loading() ||
                  (detailItem().kind === "illustration" ? images().length === 0 : chapters().length === 0)
                }
                onPress={startReading}
              >
                {hasHistory() ? t("detail.continueReading") : t("detail.startReading")}
              </Button>
              <Button
                testID="detail-toggle-library"
                variant={saved() ? "secondary" : "outline"}
                leadingIcon="bookmark"
                onPress={() => void toggleLibraryItem(detailItem())}
              >
                {saved() ? t("detail.inLibrary") : t("detail.addToLibrary")}
              </Button>
              {detailItem().kind === "illustration" && images().length > 0 ? (
                <Button
                  testID="detail-download-illustration"
                  variant="outline"
                  leadingIcon="download"
                  onPress={() => void handleDownloadIllustration()}
                >
                  {t("detail.download")}
                </Button>
              ) : null}
            </View>
          </View>
        </Surface>

        {detailItem().summary ? (
          <Surface variant="muted" class="gap-1">
            <Text class="text-sm text-foreground">{detailItem().summary}</Text>
          </Surface>
        ) : null}

        {downloadNotice() ? (
          <Surface variant="muted" class="py-2.5 px-3">
            <Text class="text-xs text-foreground">{downloadNotice()}</Text>
          </Surface>
        ) : null}

        {loading() ? (
          <View class="items-center justify-center py-8 gap-2">
            <Spinner />
            <Text class="text-sm text-muted-foreground">{t("ui.spinner.loading")}</Text>
          </View>
        ) : error() ? (
          adultConfirmationRequired() ? (
            <AdultContentNotice
              sourceName={source()?.name ?? detailItem().sourceId}
              onConfirm={handleConfirmAdultContent}
            />
          ) : (
            <Empty
              icon="alert-circle"
              title={t("reader.loadFailed")}
              description={error()!.message}
              action={
                <Button variant="outline" onPress={() => void loadDetail()}>
                  {t("startup.action.retry")}
                </Button>
              }
            />
          )
        ) : detailItem().kind === "illustration" ? (
          <View class="gap-3">
            <Text class="text-sm font-medium text-muted-foreground">
              {t("detail.imagesHeading", { count: images().length })}
            </Text>
            <List
              viewport="parent"
              class="w-full"
              each={imageRows()}
              estimatedItemSize={216}
              keyExtractor={(row, rowIdx) =>
                row.map((entry) => (entry ? `${entry.idx}:${entry.img.thumbUrl ?? entry.img.url}` : "_")).join("|") ||
                `img-row-${rowIdx}`
              }
              onPrefetch={({ first, last }) => {
                const prefetchItems = imageRows()
                  .slice(first, last + 1)
                  .flat()
                  .filter((entry): entry is { img: ImageAsset; idx: number } => entry !== null)
                  .map(({ img }) => ({
                    url: rewritePixivImageUrl(img.thumbUrl ?? img.url),
                    referer: img.referer ?? detailItem().coverReferer,
                  }));
                if (prefetchItems.length > 0) {
                  void ImageCache.prefetch(prefetchItems).catch(() => undefined);
                }
              }}
            >
              {(row) => (
                <View class="w-full flex-row gap-3 pb-3">
                  {row().map((entry) =>
                    entry ? (
                      <Surface variant="card" class="flex-1 min-w-0 p-2 gap-2">
                        <CachedImage
                          url={entry.img.thumbUrl ?? entry.img.url}
                          referer={entry.img.referer ?? detailItem().coverReferer}
                          class="w-full h-36 rounded-md"
                          objectFit="cover"
                        />
                        <Button
                          variant="outline"
                          size="sm"
                          onPress={() =>
                            props.onOpenIllustrationViewer(detailItem(), images(), entry.idx)
                          }
                        >
                          {`#${entry.idx + 1}`}
                        </Button>
                      </Surface>
                    ) : (
                      <View class="flex-1 min-w-0" />
                    ),
                  )}
                </View>
              )}
            </List>
          </View>
        ) : chapters().length === 0 ? (
          <Empty
            icon="book-open"
            title={t("detail.noChapters")}
            description={detailItem().title}
            action={
              <Button variant="outline" onPress={() => void loadDetail()}>
                {t("startup.action.retry")}
              </Button>
            }
          />
        ) : (
          <View class="gap-2">
            <Text class="text-sm font-medium text-muted-foreground">
              {t("detail.chaptersHeading", { count: chapters().length })}
            </Text>
            <Surface variant="card" class="p-2 gap-1">
              {chapters().map((ch, idx) => (
                <View class="gap-1">
                  {idx > 0 ? <Separator /> : null}
                  <ListItem
                    testID={`detail-chapter-${idx}`}
                    leadingIcon="book-open"
                    title={ch.title}
                    subtitle={ch.pageCount ? t("detail.pageCount", { count: ch.pageCount }) : undefined}
                    trailing={
                      detailItem().kind === "manga" ? (
                        <Button
                          variant="ghost"
                          size="sm"
                          leadingIcon="download"
                          onPress={() => void handleDownloadChapter(ch)}
                        >
                          {t("detail.download")}
                        </Button>
                      ) : undefined
                    }
                    onPress={() => {
                      if (detailItem().kind === "novel" && props.onOpenNovelReader) {
                        props.onOpenNovelReader(detailItem(), chapters(), idx);
                      } else {
                        props.onOpenMangaReader(detailItem(), chapters(), idx, 0);
                      }
                    }}
                  />
                </View>
              ))}
            </Surface>
          </View>
        )}
      </View>
    </Scroll>
  );
}
