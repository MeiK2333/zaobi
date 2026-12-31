import { batch, cleanup, computed, effect, Image, reduceMotion, Scroll, signal, untracked, View, type ScrollRef } from "nsh";
import { getCachedResolvedImage } from "../../core/bridge";
import { t } from "../../core/i18n";
import type { ImageAsset, MediaItem } from "../../core/types";
import { rewritePixivImageUrl } from "../../sources/pixivImage";
import { MangaImage } from "./MangaImage";
import { pageTap } from "./pageTap";

interface StripProps {
  pages: ImageAsset[];
  item: MediaItem;
  initialPage: number;
  initialFraction: number;
  seek: { id: number; progress: number } | null;
  resetZoom?: number;
  hasPrevious?: boolean;
  hasNext?: boolean;
  previous?: ImageAsset;
  next?: ImageAsset;
  onPosition: (p: { page: number; fraction: number; progress: number; last: number }) => void;
  onStep: (delta: number) => void;
  onMenu: () => void;
  onRead: () => void;
  onZoom: (scale: number) => void;
  onReady: (asset: ImageAsset) => void;
  onFailed?: (asset: ImageAsset) => void;
  onPreviewMap: (fn: (progress: number) => number) => void;
  onProgressMap?: (fn: (page: number) => number) => void;
}

interface Row { page: number; top: number; height: number; asset: ImageAsset }

const MOBILE_SIDE_MARGIN = 16;
const DESKTOP_MIN_SIDE_MARGIN = 32;
const DESKTOP_MAX_CONTENT_WIDTH = 860;

/** Leave comfortable breathing room on both sides in strip mode across mobile and desktop widths. */
function stripContentWidth(viewportWidth: number): number {
  if (viewportWidth <= 640) {
    return Math.max(0, viewportWidth - MOBILE_SIDE_MARGIN * 2);
  }
  return Math.max(0, Math.min(viewportWidth - DESKTOP_MIN_SIDE_MARGIN * 2, DESKTOP_MAX_CONTENT_WIDTH));
}

/** One chapter per mount. The native Scroll owns zoom and offsets for all visible pages together. */
export function StripViewport(props: StripProps) {
  const ratios = props.pages.map(p => {
    const size = p.width && p.height ? p : getCachedResolvedImage(rewritePixivImageUrl(p.url));
    return size?.width && size.height ? size.height / size.width : 1.5;
  });
  const rows = signal<Row[]>([]);
  const visible = signal({ top: 0, bottom: 0 });
  const frame = signal({ left: 0, width: 0 });
  const total = signal(0);
  const zoom = signal(1);
  let scroll: ScrollRef | undefined;
  let layout: Row[] = [];
  let width = 0, contentWidth = 0, height = 0, x = 0, y = 0;
  let anchor = { page: props.initialPage, fraction: props.initialFraction };
  let restore = anchor;
  let pending = 0;
  let disposed = false;
  cleanup(() => { disposed = true; });

  function pageAt(offset: number) {
    let lo = 0, hi = layout.length;
    while (hi - lo > 1) {
      const mid = (lo + hi) >>> 1;
      if (layout[mid].top <= offset) lo = mid;
      else hi = mid;
    }
    return lo;
  }

  const extent = () => Math.max(0, total() - height / zoom());
  function position(offset: number) {
    const max = extent();
    y = Math.min(max, Math.max(0, offset));
    const bottom = Math.min(total(), y + height / zoom());
    const page = pageAt(y), last = pageAt(bottom - 0.001);
    const row = layout[page];
    anchor = { page, fraction: (y - row.top) / row.height };
    // Keep off-screen rows as exact space: native List estimates alone drift on long, mixed-height chapters.
    if (rows()[0] !== row || rows().length !== last - page + 1) rows.set(layout.slice(page, last + 1));
    visible.set({ top: y, bottom });
    props.onPosition({ ...anchor, last, progress: max ? y / max : 0 });
  }

  function jump(offset: number) {
    position(offset);
    const run = ++pending;
    const target = y * zoom();
    // Wait for the new image heights to reach native layout before applying the saved anchor.
    void scroll?.measure().then(bounds => {
      if (bounds && !disposed && run === pending) scroll?.scrollTo({ y: target, animated: false });
    }).catch(() => undefined);
  }

  function reflow() {
    if (!width || !height || !props.pages.length || disposed) return;
    contentWidth = stripContentWidth(width);
    const left = (width - contentWidth) / 2;
    let top = 0;
    layout = props.pages.map((asset, page) => {
      const row = { asset, page, top, height: contentWidth * ratios[page] };
      top += row.height;
      return row;
    });
    const target = layout[restore.page] ?? layout[0];
    batch(() => {
      frame.set({ left, width: contentWidth });
      total.set(top);
      jump(target.top + restore.fraction * target.height);
    });
  }

  function resolved(row: Row, w: number, h: number) {
    if (w <= 0 || h <= 0 || ratios[row.page] === h / w || disposed) return;
    ratios[row.page] = h / w;
    reflow();
  }

  effect(() => {
    props.onPreviewMap(progress => pageAt(progress * extent()));
    props.onProgressMap?.(page => extent() ? Math.min(1, (layout[page]?.top ?? 0) / extent()) : 0);
  });
  let previousSeek = props.seek?.id;
  effect(() => {
    const seek = props.seek;
    if (!seek || seek.id === previousSeek) return;
    previousSeek = seek.id;
    if (layout.length) untracked(() => {
      tap.cancel();
      jump(seek.progress * extent());
      restore = anchor;
    });
  });

  function magnify(scale: number, centerX: number, centerY: number) {
    scroll?.zoomTo({ scale, x: centerX, y: centerY, animated: !reduceMotion() });
    zoom.set(scale);
    props.onZoom(scale);
  }
  const reset = () => magnify(1, width / 2, y + height / (2 * zoom()));
  let token = props.resetZoom;
  effect(() => {
    if (props.resetZoom === token) return;
    token = props.resetZoom;
    untracked(reset);
  });
  const tap = pageTap(props.onMenu, point => {
    props.onRead();
    if (zoom() > 1) reset();
    else magnify(2, x + point.x, y + point.y);
  }, props.onMenu);

  // A drag past the native overscroll range continues into the adjacent chapter.
  const pull = 48;
  const edge = signal(0);
  const preview = computed(() => {
    const asset = edge() < 0 ? props.previous : edge() > 0 ? props.next : undefined;
    if (!asset) return;
    const url = rewritePixivImageUrl(asset.url);
    const cache = getCachedResolvedImage(url);
    const src = cache?.fileUrl ?? (/^(asset:|file:|data:)/.test(url) ? url : undefined);
    const size = cache ?? asset;
    if (src && size.width && size.height) return { src, height: contentWidth * size.height / size.width };
  });
  function endDrag(offset: number) {
    if (zoom() !== 1) return;
    if (offset <= -pull + 1 && props.hasPrevious) props.onStep(-1);
    else if (offset >= extent() + pull - 1 && props.hasNext) props.onStep(1);
    else if (offset < -1 || offset > extent() + 1) jump(offset);
  }

  return (
    <Scroll testID="manga-webtoon-list" class="flex-1 w-full bg-background focus-visible:ring-2 focus-visible:ring-ring"
      focusable ref={node => { scroll = node; }}
      minimumZoomScale={1} maximumZoomScale={4} scrollbar={false} scrollEventThrottle={32}
      accessibilityLabel={t("reader.manga.menu")} onPress={tap.press}
      accessibilityActions={zoom() > 1 ? [{ name: "reset", label: t("reader.manga.resetZoom") }] : []}
      onAccessibilityAction={({ actionName }) => { if (actionName === "reset") reset(); }}
      onLayout={({ bounds: { size } }) => {
        if (!size.width || !size.height || (width === size.width && height === size.height)) return;
        width = size.width;
        height = size.height;
        reflow();
      }}
      bounces
      contentInset={{ top: props.hasPrevious ? pull : 0, bottom: props.hasNext ? pull : 0 }}
      onScrollEnd={({ offset }) => endDrag(offset.y)}
      onScrollDragStart={() => { pending++; tap.cancel(); props.onRead(); }}
      onScroll={({ offset, zoomScale }) => {
        if (!layout.length || zoomScale <= 0) return;
        const moved = zoomScale !== zoom() || Math.abs(y - offset.y / zoomScale) > 1;
        if (zoomScale !== zoom()) {
          zoom.set(zoomScale);
          props.onZoom(zoomScale);
        }
        x = offset.x / zoomScale;
        edge.set(zoomScale !== 1 ? 0 : offset.y < -1 ? -1 : offset.y > extent() + 1 ? 1 : 0);
        position(offset.y / zoomScale);
        // Until the reader moves, keep the original anchor even when an estimated final page clamps it.
        if (moved) restore = anchor;
      }}>
      <View class="w-full" style={{ height: total() }}>
        {preview() ? (
          <View class="absolute overflow-hidden" accessibilityElementsHidden
            style={{
              left: frame().left,
              width: frame().width,
              top: edge() < 0 ? -pull : total(),
              height: pull,
              pointerEvents: "none",
            }}>
            <Image class="absolute w-full" src={preview()!.src}
              style={{ top: edge() < 0 ? pull - preview()!.height : 0, height: preview()!.height }} />
          </View>
        ) : null}
        <Each of={rows()} key={row => `${row.asset.url}:${row.page}`}>
          {row => (
            <View
              class="absolute"
              testID={`manga-strip-${row().page}`}
              style={{ left: frame().left, width: frame().width, top: row().top, height: row().height }}
            >
              <MangaImage asset={row().asset} item={props.item} page={row().page} class="w-full h-full"
                visibleTop={Math.max(0, visible().top - row().top)}
                visibleHeight={Math.min(row().top + row().height, visible().bottom) - Math.max(row().top, visible().top)}
                onResolved={info => resolved(row(), info.width, info.height)}
                onReady={props.onReady} onFailed={props.onFailed} />
            </View>
          )}
        </Each>
      </View>
    </Scroll>
  );
}
