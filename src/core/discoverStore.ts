import { batch, computed, signal } from "nsh";
import { listSources } from "../sources/registry";
import type { MediaItem, MediaKindFilter } from "./types";

export type DiscoverSortTab = "popular" | "latest";

const _kind = signal<MediaKindFilter>("all");
const _selectedSourceId = signal<string | null>(null);
const _tab = signal<DiscoverSortTab>("popular");
const _query = signal("");
const _items = signal<MediaItem[]>([]);
const _loading = signal(false);
const _error = signal<string | null>(null);
const _hasNext = signal(false);
const _nextCursor = signal<string | undefined>(undefined);
const _hasFetched = signal(false);
const _scrollY = signal(0);

let runId = 0;

export const availableDiscoverSources = computed(() => listSources(_kind()));

export const activeDiscoverSource = computed(() => {
  const list = availableDiscoverSources();
  const chosen = _selectedSourceId();
  return list.find((source) => source.id === chosen) ?? list[0] ?? null;
});

export function discoverKind(): MediaKindFilter {
  return _kind();
}

export function discoverTab(): DiscoverSortTab {
  return _tab();
}

export function discoverQuery(): string {
  return _query();
}

export function discoverItems(): MediaItem[] {
  return _items();
}

export function discoverLoading(): boolean {
  return _loading();
}

export function discoverError(): string | null {
  return _error();
}

export function discoverHasNext(): boolean {
  return _hasNext();
}

export function discoverNextCursor(): string | undefined {
  return _nextCursor();
}

export function discoverHasFetched(): boolean {
  return _hasFetched();
}

export function discoverScrollY(): number {
  return _scrollY();
}

export function setDiscoverQuery(value: string): void {
  _query.set(value);
}

export function setDiscoverScrollY(y: number): void {
  _scrollY.set(Math.max(0, y));
}

export function setDiscoverKind(next: MediaKindFilter): void {
  if (_kind() === next) return;
  runId++;
  batch(() => {
    _kind.set(next);
    _selectedSourceId.set(null);
    _items.set([]);
    _error.set(null);
    _hasNext.set(false);
    _nextCursor.set(undefined);
    _hasFetched.set(false);
    _loading.set(false);
    _scrollY.set(0);
  });
}

export function selectDiscoverSource(sourceId: string): void {
  if (_selectedSourceId() === sourceId && _items().length > 0) return;
  batch(() => {
    _selectedSourceId.set(sourceId);
    _items.set([]);
    _error.set(null);
    _hasNext.set(false);
    _nextCursor.set(undefined);
    _scrollY.set(0);
  });
  void fetchDiscoverList();
}

export function setDiscoverTab(next: DiscoverSortTab): void {
  if (_tab() === next && _items().length > 0) return;
  batch(() => {
    _tab.set(next);
    _items.set([]);
    _error.set(null);
    _hasNext.set(false);
    _nextCursor.set(undefined);
    _scrollY.set(0);
  });
  void fetchDiscoverList();
}

export async function fetchDiscoverList(cursor?: string): Promise<void> {
  const source = activeDiscoverSource();
  if (!source) {
    batch(() => {
      _items.set([]);
      _hasNext.set(false);
      _nextCursor.set(undefined);
    });
    return;
  }

  const kind = _kind();
  const targetKind = kind === "all" ? source.kinds[0] : kind;
  const currentRun = ++runId;
  batch(() => {
    if (!cursor) {
      _items.set([]);
      _hasNext.set(false);
      _nextCursor.set(undefined);
      _scrollY.set(0);
    }
    _loading.set(true);
    _error.set(null);
    _hasFetched.set(true);
  });

  try {
    const q = _query().trim();
    const result = q
      ? await source.search(targetKind, q, cursor)
      : await source.discover(targetKind, _tab(), cursor);
    if (currentRun !== runId) return;
    batch(() => {
      _items.set(cursor ? [..._items(), ...result.items] : result.items);
      _hasNext.set(result.hasNext);
      _nextCursor.set(result.nextCursor);
    });
  } catch (err) {
    if (currentRun !== runId) return;
    _error.set(err instanceof Error ? err.message : String(err));
  } finally {
    if (currentRun === runId) {
      _loading.set(false);
    }
  }
}

export function resetDiscoverStore(): void {
  runId++;
  batch(() => {
    _kind.set("all");
    _selectedSourceId.set(null);
    _tab.set("popular");
    _query.set("");
    _items.set([]);
    _loading.set(false);
    _error.set(null);
    _hasNext.set(false);
    _nextCursor.set(undefined);
    _hasFetched.set(false);
    _scrollY.set(0);
  });
}
