import { reduceMotion } from "nsh";

/**
 * Shared motion tokens for zaobi (all durations <= 300ms; exits faster than entrances).
 * Always respect `reduceMotion()` / `motion-reduce:`.
 */
export const MOTION = {
  fast: 120,
  normal: 200,
  progress: 280,
  spinnerPeriod: 900,
  spring: { stiffness: 420, damping: 32, mass: 1 },
} as const;

export function motionDuration(ms: number): number {
  return reduceMotion() ? 0 : ms;
}
