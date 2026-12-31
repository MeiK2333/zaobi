/**
 * Session-scoped adult-content confirmations.
 *
 * AO3 stores its own confirmation in a browser cookie, which the native transport does not
 * share. The app therefore remembers only the works the user explicitly confirmed while it is
 * running; a restart asks again.
 */
const confirmedMediaIds = new Set<string>();

export function isAdultContentConfirmed(mediaId: string): boolean {
  return confirmedMediaIds.has(mediaId);
}

export function confirmAdultContent(mediaId: string): void {
  confirmedMediaIds.add(mediaId);
}
