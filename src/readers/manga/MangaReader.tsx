import { batch, cleanup, computed, effect, keymap, lifecycle, signal, Text, untracked, View } from "nsh";
import { getCachedResolvedImage, ImageCache, setCachedResolvedImage } from "../../core/bridge";
import { loadOfflineMangaPages } from "../../core/downloads";
import { requestErrorMessage } from "../../core/errors";
import { t } from "../../core/i18n";
import { consumeMangaHint, imageCacheLimitBytes, mangaPreferences, recordReadHistory, saveMangaPreferences } from "../../core/store";
import type { Chapter, ImageAsset, MangaPreferences, MediaItem } from "../../core/types";
import { rewritePixivImageUrl } from "../../sources/pixivImage";
import { getSource } from "../../sources/registry";
import { Button, Empty, Spinner, Toast } from "../../ui";
import { groupPages, prefetchOrder } from "./navigation";
import { PagedViewport } from "./PagedViewport";
import { ReaderMenu } from "./ReaderMenu";
import { StripViewport } from "./StripViewport";

/** Chapter and page offsets are zero-based. Only the strip restores a position within an image. */
export interface MangaReaderProps {
  item: MediaItem;
  chapters: Chapter[];
  initialChapterIndex: number;
  initialPage?: number;
  initialFraction?: number;
  preloadedPages?: ImageAsset[];
  loadPages?: (chapter: Chapter) => Promise<ImageAsset[]>;
  onClose: () => void;
}

const clamp = (n: number, max = 1) => Math.max(0, Math.min(max, Number.isFinite(n) ? n : 0));

/** The reader owns the location; viewports own gestures and report only logical positions. */
export function MangaReader(props: MangaReaderProps) {
  const item = props.item;
  const settings = computed(() => mangaPreferences(item.id));
  const strip = () => settings().mode === "webtoon";
  const chapter = signal(props.initialChapterIndex);
  const pages = signal<ImageAsset[]>([]);
  const loading = signal(true);
  const error = signal("");
  const menu = signal(false);
  const panel = signal(false);
  const notice = signal("");
  const zoomed = signal(false);
  const resetZoom = signal(0);
  const seek = signal<{ id: number; progress: number } | null>(null);
  const page = signal(0);
  const last = signal(0);
  const fraction = signal(0);
  const stripProgress = signal(0);
  const wide = signal(new Set<ImageAsset>());
  const layout = computed(() => groupPages(pages(), settings().mode === "double", settings().offset, wide()));
  const index = () => layout().index[page()] ?? 0;
  const first = () => strip() ? page() : layout().starts[index()] ?? 0;
  const end = () => strip() ? last() : first() + (layout().spreads[index()]?.length ?? 1) - 1;
  const progress = () => strip() ? stripProgress() : index() / Math.max(1, layout().spreads.length - 1);
  const direction = signal(1);
  const settled = new Set<ImageAsset>();
  const revision = signal(0);
  let previewStrip = (value: number) => Math.round(value * (pages().length - 1));
  let progressAt = (n: number) => n / Math.max(1, pages().length - 1);
  let run = 0;
  let disposed = false;
  let seekId = 0;
  let retry = () => {};
  let adjacent: { index: number; result: Promise<ImageAsset[]> } | undefined;
  const previous = signal<ImageAsset | undefined>(undefined);
  const next = signal<ImageAsset | undefined>(undefined);

  function dismiss() { menu.set(false); panel.set(false); }
  function toggleMenu() { if (!panel()) { notice.set(""); menu.update(v => !v); } }
  function reading() { if (!panel()) dismiss(); }
  function reset() { resetZoom.update(n => n + 1); zoomed.set(false); }
  function onZoom(scale: number) { zoomed.set(scale > 1.01); }
  function notify(text: string) { if (!disposed) notice.set(text); }
  effect(() => {
    if (!notice()) return;
    const timer = setTimeout(() => notice.set(""), 2800);
    return () => clearTimeout(timer);
  });

  async function fetchChapter(i: number) {
    const ch = props.chapters[i];
    if (props.preloadedPages && i === props.initialChapterIndex) return props.preloadedPages;
    if (props.loadPages) return props.loadPages(ch);
    if (!ch) throw new Error(t("reader.unsupportedSource"));
    const offline = await loadOfflineMangaPages(ch.id);
    if (offline) return offline;
    const source = getSource(item.sourceId);
    if (!source?.getMangaPages) throw new Error(t("reader.unsupportedSource"));
    return source.getMangaPages(ch.externalId);
  }

  async function openChapter(i: number, start = 0, within = 0, initial = false) {
    if (!props.chapters[i]) {
      if (initial) loading.set(false);
      return;
    }
    const id = ++run;
    const backwards = i < chapter() || start === -1;
    retry = () => void openChapter(i, start, within, initial);
    const pending = adjacent?.index === i ? adjacent.result : null;
    adjacent = undefined;
    const outgoing = pages();
    batch(() => {
      dismiss();
      previous.set(i === chapter() + 1 ? outgoing[outgoing.length - 1] : undefined);
      next.set(i === chapter() - 1 ? outgoing[0] : undefined);
      loading.set(true);
      error.set("");
      notice.set("");
      chapter.set(i);
      pages.set([]);
      seek.set(null);
      zoomed.set(false);
    });
    try {
      const list = await (pending ?? fetchChapter(i));
      if (id !== run) return;
      const n = start === -1 ? list.length - 1 : clamp(Math.trunc(start), list.length - 1);
      settled.clear();
      batch(() => {
        wide.set(new Set());
        pages.set(list);
        page.set(Math.max(0, n));
        last.set(Math.max(0, n));
        fraction.set(clamp(within));
        stripProgress.set(clamp((n + within) / Math.max(1, list.length)));
        direction.set(backwards ? -1 : 1);
        loading.set(false);
      });
      if (!list.length) return;
      if (!initial) notify(props.chapters[i].title);
      else if (consumeMangaHint()) notify(t(strip() ? "reader.manga.stripHint" : "reader.manga.pagedHint"));
    } catch (cause) {
      if (id !== run) return;
      error.set(requestErrorMessage(cause));
      loading.set(false);
    }
  }

  function saveSettings(next: MangaPreferences, asDefault = false) {
    void saveMangaPreferences(asDefault ? null : item.id, next).then(() => {
      if (asDefault) notify(t("reader.manga.saved"));
    }).catch(() => notify(t("reader.manga.saveFailed")));
  }
  function changeSettings(next: MangaPreferences) {
    batch(() => {
      reset();
      seek.set(null);
      saveSettings(next);
    });
  }
  effect(() => untracked(() => {
    saveSettings(settings());
    void openChapter(props.initialChapterIndex, props.initialPage, props.initialFraction, true);
  }));

  // Coalesce scrolling, flush on suspension/exit, and serialize writes so older pages cannot win.
  let pendingHistory: Parameters<typeof recordReadHistory>[0] | undefined;
  let writing = false;
  async function flush() {
    if (writing) return;
    writing = true;
    while (pendingHistory) {
      const entry = pendingHistory;
      pendingHistory = undefined;
      try { await recordReadHistory(entry); }
      catch { notify(t("reader.manga.historyFailed")); }
    }
    writing = false;
  }
  effect(() => {
    const ch = props.chapters[chapter()];
    if (!ch || !pages().length) return;
    pendingHistory = {
      item, chapterId: ch.id, chapterTitle: ch.title,
      position: { kind: "manga", page: first(), total: pages().length, fraction: strip() ? fraction() : 0 },
    };
    if (!strip() || lifecycle() !== "active") { void flush(); return; }
    const timer = setTimeout(() => void flush(), 300);
    return () => clearTimeout(timer);
  });
  cleanup(() => { disposed = true; ++run; void flush(); });

  function onSize(asset: ImageAsset, width: number, height: number) {
    if (width > height && height > 0 && !wide().has(asset) && pages().includes(asset)) {
      wide.update(previous => new Set(previous).add(asset));
    }
  }
  function onSettled(asset: ImageAsset) {
    if (settled.has(asset)) return;
    settled.add(asset);
    revision.update(n => n + 1);
  }

  // Native prefetch enqueues the entire batch immediately. Keep a single replaceable queue
  // here instead, resolving one image at a time through the same native disk cache.
  let queue: ImageAsset[] = [];
  let warming = false;
  async function warm() {
    if (warming) return;
    warming = true;
    while (queue.length && !disposed && lifecycle() === "active") {
      const asset = queue.shift()!;
      const url = rewritePixivImageUrl(asset.url);
      if (url.startsWith("file://") || url.startsWith("asset:/") || url.startsWith("data:")) continue;
      if (!/^https?:\/\//i.test(url) || getCachedResolvedImage(url) || settled.has(asset)) continue;
      try {
        const info = await ImageCache.resolve({ url, referer: asset.referer ?? item.coverReferer, timeoutMs: 15000 });
        if (!disposed) { setCachedResolvedImage(url, info); onSize(asset, info.width, info.height); }
      } catch { /* A speculative miss is handled when the reader reaches this page. */ }
    }
    warming = false;
  }
  effect(() => {
    revision();
    queue = [];
    const list = pages();
    if (!list.length || lifecycle() !== "active" || !imageCacheLimitBytes()) return;
    const a = first(), b = end(), d = direction();
    for (let i = a; i <= b; ++i) if (!settled.has(list[i])) return;
    const neighbor = chapter() + d;
    const nearEdge = d > 0 ? b >= list.length - 3 : a <= 2;
    let stale = false;
    const timer = setTimeout(() => {
      queue = prefetchOrder(a, b, list.length, d).map(n => list[n]);
      void warm();
      if (nearEdge && props.chapters[neighbor]) {
        const result = adjacent?.index === neighbor ? adjacent.result : fetchChapter(neighbor);
        adjacent = { index: neighbor, result };
        void result.then(images => {
          if (stale || !images.length) return;
          const asset = images[d > 0 ? 0 : images.length - 1];
          (d > 0 ? next : previous).set(asset);
          queue.push(asset);
          void warm();
        }).catch(() => { if (adjacent?.result === result) adjacent = undefined; });
      }
    }, 100);
    return () => { stale = true; clearTimeout(timer); };
  });

  function move(n: number) {
    if (page() !== n) direction.set(n > page() ? 1 : -1);
    page.set(n);
    fraction.set(0);
  }
  function cross(delta: number) {
    if (!loading() && !zoomed()) void openChapter(chapter() + delta, delta < 0 ? -1 : 0, delta < 0 ? 1 : 0);
  }
  function step(delta: number) {
    if (!pages().length || zoomed() || panel()) return;
    reading();
    if (strip()) {
      const target = first() + delta;
      if (delta > 0 && progress() >= 1) cross(delta);
      else if (pages()[target]) seek.set({ id: ++seekId, progress: progressAt(target) });
      else cross(delta);
    } else {
      const target = layout().starts[index() + delta];
      if (target === undefined) cross(delta);
      else move(target);
    }
  }
  function preview(value: number) {
    return strip() ? previewStrip(value) : layout().starts[Math.round(clamp(value) * (layout().starts.length - 1))] ?? 0;
  }
  function jump(value: number) {
    reset();
    dismiss();
    if (strip()) seek.set({ id: ++seekId, progress: clamp(value) });
    else move(preview(value));
  }
  function track(p: { page: number; last: number; fraction: number; progress: number }) {
    if (!pages()[p.page] || !strip()) return;
    batch(() => {
      if (p.page !== page()) direction.set(p.page > page() ? 1 : -1);
      else if (p.fraction !== fraction()) direction.set(p.fraction > fraction() ? 1 : -1);
      page.set(p.page);
      last.set(p.last);
      fraction.set(p.fraction);
      stripProgress.set(p.progress);
    });
  }
  effect(() => {
    if (panel()) return;
    return keymap.bind({
      m: toggleMenu, space: () => step(1), "0": reset,
      escape: () => menu() ? dismiss() : props.onClose(),
      left: () => step(!strip() && settings().rtl ? 1 : -1),
      right: () => step(!strip() && settings().rtl ? -1 : 1),
      pageup: () => step(-1), pagedown: () => step(1),
    });
  });

  return (
    <View class="flex-1 w-full bg-background">
      {loading() ? (
        <View class="flex-1 items-center justify-center gap-2">
          <Spinner /><Text class="text-muted-foreground">{t("ui.spinner.loading")}</Text>
          <Button variant="ghost" onPress={props.onClose}>{t("common.back")}</Button>
        </View>
      ) : error() || !pages().length ? (
        <Empty icon={error() ? "alert-circle" : "image"} title={error() ? t("reader.loadFailed") : t("reader.noPages")}
          description={error() || props.item.title}
          action={<Button variant="outline" onPress={() => retry()}>{t("startup.action.retry")}</Button>} />
      ) : strip() ? (
        <StripViewport pages={pages()} item={item} initialPage={page()} initialFraction={fraction()}
          hasPrevious={chapter() > 0} hasNext={chapter() + 1 < props.chapters.length}
          previous={previous()} next={next()}
          seek={seek()} resetZoom={resetZoom()} onPosition={track} onStep={cross} onMenu={toggleMenu}
          onRead={reading} onZoom={onZoom} onReady={onSettled} onFailed={onSettled}
          onPreviewMap={fn => { previewStrip = fn; }} onProgressMap={fn => { progressAt = fn; }} />
      ) : (
        <PagedViewport spreads={layout().spreads} index={index()} rtl={settings().rtl} item={item}
          previous={previous()} next={next()}
          firstPage={first()} onStep={step} onMenu={toggleMenu} onRead={reading} onZoom={onZoom}
          resetZoom={resetZoom()} onReady={onSettled} onFailed={onSettled} onSize={onSize} />
      )}
      {menu() || (!loading() && !pages().length) ? (
        <ReaderMenu item={item} chapters={props.chapters} chapter={chapter()} pages={pages()} page={first()}
          positions={strip() ? undefined : layout().starts.length} progress={progress()} previewPage={preview}
          settings={settings()} onSettings={changeSettings}
          onDefault={() => saveSettings(settings(), true)} onSeek={jump} onChapter={i => void openChapter(i)}
          onClose={props.onClose} onHide={dismiss} onStep={step} zoomed={zoomed()} onResetZoom={reset}
          onPanel={open => panel.set(open)} />
      ) : null}
      {notice() ? (
        <View class="absolute inset-x-0 bottom-10 items-center" style={{ pointerEvents: "none" }}>
          <Toast title={notice()} onDismissRequest={() => notice.set("")} />
        </View>
      ) : null}
    </View>
  );
}
