import {
  cleanup, createAnimatedValue, effect, Image, linkedSignal, platform, reduceMotion, Scroll, signal, View, windowSize,
  type PanEvent, type ScrollRef,
} from "nsh";
import { getCachedResolvedImage } from "../../core/bridge";
import { t } from "../../core/i18n";
import type { ImageAsset, MediaItem } from "../../core/types";
import { rewritePixivImageUrl } from "../../sources/pixivImage";
import { MOTION } from "../../ui";
import { MangaImage } from "./MangaImage";
import { pageTap } from "./pageTap";

interface PagedViewportProps {
  item: MediaItem;
  spreads: ImageAsset[][];
  index: number;
  firstPage: number;
  rtl: boolean;
  previous?: ImageAsset;
  next?: ImageAsset;
  resetZoom?: number;
  onStep: (delta: number) => void;
  onMenu: () => void;
  onRead: () => void;
  onZoom: (scale: number) => void;
  onReady: (asset: ImageAsset) => void;
  onFailed?: (asset: ImageAsset) => void;
  onSize?: (asset: ImageAsset, width: number, height: number) => void;
}

// During a drag, don't start speculative downloads or expose offscreen retry actions.
function preview(asset: ImageAsset) {
  const url = rewritePixivImageUrl(asset.url);
  return /^(asset:|file:|data:)/.test(url) ? url : getCachedResolvedImage(url)?.fileUrl;
}

/** Controlled spread cursor. Native pan drives the track; native Scroll owns
 * pinch zoom and all dragging while enlarged. A step always means one spread. */
export function PagedViewport(props: PagedViewportProps) {
  let scroll: ScrollRef | undefined;
  const size = signal({ width: 0, height: 0 });
  // Seeking externally must invalidate in-flight gestures, including their delayed single tap.
  const trackPage = () => { void props.firstPage; void props.resetZoom; };
  const zoomed = linkedSignal(() => { trackPage(); return false; });
  const dragging = linkedSignal(() => { trackPage(); return false; });
  const pinching = signal(false);
  const canDrag = () => !zoomed() && !pinching();
  const shift = createAnimatedValue(0);
  const direction = () => props.rtl ? -1 : 1;
  const row = () => props.rtl ? "flex-row-reverse" : "flex-row";

  function neighbor(delta: number) {
    const spread = props.spreads[props.index + delta];
    if (spread) return spread;
    const edge = delta > 0 ? props.next : props.previous;
    return edge ? [edge] : [];
  }

  function zoom(scale: number, x?: number, y?: number) {
    zoomed.set(scale > 1);
    scroll?.zoomTo({ scale, x, y, animated: !reduceMotion() });
    props.onZoom(scale);
  }

  const tap = pageTap(({ x }) => {
    const fraction = x / size().width;
    if (zoomed() || (fraction >= 0.3 && fraction <= 0.7)) props.onMenu();
    else props.onStep((fraction < 0.3 ? -1 : 1) * direction());
  }, ({ x, y }) => {
    props.onRead();
    zoom(zoomed() ? 1 : 2, x, y);
  }, () => props.onMenu(), trackPage);

  effect(() => {
    trackPage();
    shift.set(0);
    scroll?.zoomTo({ scale: 1, animated: false });
  });
  cleanup(() => shift.set(0));

  function start() {
    tap.cancel();
    props.onRead();
    dragging.set(true);
  }

  async function release({ cancelled, origin, translation, velocity }: PanEvent) {
    const width = size().width;
    // Same 20pt edge band as NSH's native PanActivation.edge. Never convert
    // a system back gesture (including its cancellation) into a page turn.
    const edge = !platform.desktop && (origin.x < 20 || origin.x > windowSize().width - 20);
    const flick = Math.abs(velocity.x) > 500 && velocity.x * translation.x > 0;
    const turn = !cancelled && !edge && canDrag() && width > 0 &&
      Math.abs(translation.x) > Math.abs(translation.y) && (flick || Math.abs(translation.x) > width / 4);
    const delta = -Math.sign(translation.x) * direction();
    const adjacent = neighbor(delta);
    if (!reduceMotion()) {
      const target = turn && adjacent.length ? Math.sign(translation.x) * width : 0;
      const { finished } = await shift.spring(target, MOTION.spring);
      if (!finished) return;
    }
    shift.set(0);
    dragging.set(false);
    if (turn) props.onStep(delta);
  }

  return (
    <View class="flex-1 w-full overflow-hidden" onLayout={({ bounds }) => size.set(bounds.size)}
      onTouchStartCapture={({ touches }) => {
        pinching.set(touches.length > 1);
        if (touches.length > 1) {
          tap.cancel();
          props.onRead();
          shift.set(0);
          dragging.set(false);
        }
      }}
      onTouchEndCapture={({ touches }) => { if (!touches.length) pinching.set(false); }}
      onTouchCancelCapture={() => pinching.set(false)}
      pan={canDrag() ? { x: shift } : undefined}
      panActivation={canDrag() ? { activeOffsetX: 12, failOffsetY: 12 } : undefined}
      onPanStart={canDrag() ? start : undefined} onPanEnd={canDrag() ? release : undefined}>
      <View class="flex-1 w-full" style={{ transform: [{ translateX: shift }] }}>
        {dragging() ? [-1, 1].map(side => (
          <View class={`absolute top-0 w-full h-full ${row()}`}
            style={{ left: side * size().width, pointerEvents: "none" }} accessibilityElementsHidden>
            {neighbor(side * direction()).map(preview).map(src => (
              <View class="flex-1 h-full">
                {src ? <Image class="w-full h-full" src={src} style={{ objectFit: "contain" }} /> : null}
              </View>
            ))}
          </View>
        )) : null}
        <Scroll testID="manga-paged-scroll" ref={node => { scroll = node; }}
          class="flex-1 w-full focus-visible:ring-2 focus-visible:ring-ring" scrollbar={false}
          minimumZoomScale={1} maximumZoomScale={4} centerContent bounces={false}
          onPress={tap.press} focusable accessibilityLabel={t("reader.manga.menu")}
          accessibilityActions={zoomed() ? [{ name: "reset", label: t("reader.manga.resetZoom") }] : [
            { name: "prev", label: t("reader.prevPage") }, { name: "next", label: t("reader.nextPage") },
          ]}
          onAccessibilityAction={({ actionName }) => {
            if (actionName === "reset") zoom(1);
            if (!zoomed() && actionName === "prev") props.onStep(-1);
            if (!zoomed() && actionName === "next") props.onStep(1);
          }}
          onScrollDragStart={() => { tap.cancel(); props.onRead(); }}
          onScroll={({ zoomScale }) => {
            zoomed.set(zoomScale > 1.01);
            props.onZoom(zoomScale);
          }}>
          <View class={row()} style={size()}>
            {(props.spreads[props.index] ?? []).map((asset, offset) => (
              <MangaImage item={props.item} asset={asset} page={props.firstPage + offset}
                class="flex-1 h-full" onReady={props.onReady} onFailed={props.onFailed}
                onResolved={({ width, height }) => props.onSize?.(asset, width, height)} />
            ))}
          </View>
        </Scroll>
      </View>
    </View>
  );
}
