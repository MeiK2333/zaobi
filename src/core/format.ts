const BYTE_UNITS = ["B", "KB", "MB", "GB", "TB", "PB"] as const;

/**
 * Format a byte count using the largest unit that keeps the value readable,
 * e.g. `512 B`, `1.5 KB`, `12.3 MB`. Uses binary (1024) steps.
 */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return "0 B";
  }
  let value = bytes;
  let unitIndex = 0;
  while (unitIndex < BYTE_UNITS.length - 1 && value / 1024 >= 1) {
    value /= 1024;
    unitIndex += 1;
  }
  let rounded = Number(value.toFixed(unitIndex === 0 ? 0 : 1));
  // Rounding can push a value up to the next unit (e.g. 1023.96 KB -> 1 MB).
  if (rounded >= 1024 && unitIndex < BYTE_UNITS.length - 1) {
    value /= 1024;
    unitIndex += 1;
    rounded = Number(value.toFixed(1));
  }
  return `${rounded} ${BYTE_UNITS[unitIndex]}`;
}

/** Format a transfer rate in bytes per second, e.g. `128 KB/s`, `2.4 MB/s`. */
export function formatSpeed(bytesPerSec: number): string {
  return `${formatBytes(bytesPerSec)}/s`;
}
