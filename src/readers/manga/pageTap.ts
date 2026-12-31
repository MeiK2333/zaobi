import { cleanup, effect, linkedSignal, type Point, type PressEvent } from "nsh";

/** One recognizer per viewport. Native Scroll cancels presses on drag; the
 * pending first press also needs cancelling when another gesture takes over. */
export function pageTap(single: (p: Point) => void, double: (p: Point) => void, menu: () => void,
  trackPage?: () => void) {
  const pending = linkedSignal<Point | null>(() => { trackPage?.(); return null; });
  const cancel = () => pending.set(null);
  effect(() => {
    const first = pending();
    if (!first) return;
    const timer = setTimeout(() => {
      cancel();
      single(first);
    }, 250);
    cleanup(() => clearTimeout(timer));
  });

  function press({ position, clickCount }: PressEvent) {
    const first = pending();
    if (clickCount === 0) {
      cancel();
      menu();
    } else if (first && Math.hypot(first.x - position.x, first.y - position.y) < 32) {
      // Some touch backends always report a single click. Use hit slop, not click count.
      cancel();
      double(position);
    } else {
      pending.set(position);
    }
  }
  return { press, cancel };
}
