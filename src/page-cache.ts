import { limitConcurrency } from "../shared/concurrency";
import type { GalleryItem, LibraryPage, LibraryView } from "../shared/library";

export type Slot = GalleryItem | undefined;
export interface GroupRange {
  folder: string;
  start: number;
  count: number;
}
type Page = { start: number; count: number; cursor?: string; last: string };
export interface Checkpoints {
  pages: Page[];
  groups: GroupRange[];
  ratios: number[];
  next: string | null;
  total: number;
  snapshot: number;
  libraryId: string;
}
export const pageLimit = 7;

// Keep logical indices stable for history, keyboard navigation and masonry.
// Evict complete records, retaining only page boundaries and layout data.
export function pageCache(
  slots: Slot[],
  view: LibraryView,
  first: LibraryPage,
  fetchPage: (cursor?: string) => Promise<LibraryPage>,
  saved?: Checkpoints,
) {
  const cache: Checkpoints = saved ?? {
    pages: [],
    groups: [],
    ratios: [],
    next: null,
    total: first.total,
    snapshot: first.snapshot,
    libraryId: first.libraryId,
  };
  const { pages, groups, ratios } = cache;
  const resident = new Set<Page>();
  const schedule = limitConcurrency(3);
  const pending = new Map<Page, Promise<void>>();
  let visible = new Set<Page>(),
    preview = new Set<Page>();
  function locate(index: number) {
    let low = 0,
      high = pages.length;
    while (low < high) {
      const mid = (low + high) >>> 1;
      if (pages[mid].start <= index) low = mid + 1;
      else high = mid;
    }
    return pages[low - 1];
  }
  function trim(keep?: Page) {
    for (const page of resident) {
      if (resident.size <= pageLimit) break;
      if (page === keep || visible.has(page) || preview.has(page)) continue;
      resident.delete(page);
      for (let i = page.start; i < page.start + page.count; i++) slots[i] = undefined;
    }
  }
  function install(page: Page, items: GalleryItem[]) {
    resident.add(page);
    for (let i = 0; i < page.count; i++) slots[page.start + i] = items[i];
    trim(page);
  }
  function append(result: LibraryPage, cursor?: string) {
    cache.next = result.next;
    const { items } = result;
    if (!items.length) return;
    const page = {
      start: slots.length,
      count: items.length,
      cursor,
      last: items[items.length - 1].path,
    };
    pages.push(page);
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (view === "wall") ratios.push(item.width && item.height ? item.height / item.width : 1);
      else {
        const group = groups.at(-1);
        if (group?.folder === item.folder) group.count++;
        else groups.push({ folder: item.folder, start: page.start + i, count: 1 });
      }
    }
    install(page, items);
  }
  if (saved) {
    const last = pages.at(-1)!;
    slots.length = last.start + last.count;
    install(pages[0], first.items);
  } else append(first);
  async function read(page: Page) {
    if (resident.has(page)) {
      resident.delete(page);
      resident.add(page);
      return;
    }
    let request = pending.get(page);
    if (!request) {
      request = fetchPage(page.cursor)
        .then((result) => {
          if (
            result.snapshot !== cache.snapshot ||
            result.libraryId !== cache.libraryId ||
            result.total !== cache.total ||
            result.items[page.count - 1]?.path !== page.last
          )
            throw Error("The library changed. Refresh to continue.");
          install(page, result.items);
        })
        .finally(() => pending.delete(page));
      pending.set(page, request);
    }
    await request;
  }
  async function show(indices: number[], viewer = false) {
    const required = new Set<Page>();
    for (const index of indices)
      if (index >= 0 && index < slots.length) required.add(locate(index));
    const previous = viewer ? preview : visible;
    if (
      required.size === previous.size &&
      [...required].every((page) => previous.has(page) && resident.has(page))
    )
      return;
    if (viewer) preview = required;
    else visible = required;
    trim();
    // A fast scrollbar drag may cross dozens of pages before the first
    // response. Skip queued reads that have already left the viewport.
    await Promise.all(
      [...required].map((page) => {
        if (resident.has(page) || pending.has(page)) return read(page);
        return schedule(async () => {
          if (visible.has(page) || preview.has(page)) await read(page);
        });
      }),
    );
  }
  async function range(start: number, end: number, cancelled: () => boolean = () => false) {
    const result: GalleryItem[] = [];
    for (let i = start; i <= end;) {
      if (cancelled() || i >= slots.length) throw Error("Selection changed.");
      const page = locate(i);
      await read(page);
      const until = Math.min(page.start + page.count, end + 1);
      for (; i < until; i++) {
        const item = slots[i];
        if (!item) throw Error("Selection changed. Try again.");
        result.push(item);
      }
    }
    return result;
  }
  // A removed favorite can shorten a checkpoint. Its original cursor
  // still names the same boundary, even when that boundary item is gone.
  function remove(matches: (item: GalleryItem) => boolean, expected: number) {
    if (pending.size) return false;
    const removed = new Set<number>();
    for (const page of resident) {
      for (let i = page.start; i < page.start + page.count; i++)
        if (matches(slots[i]!)) removed.add(i);
    }
    // Reload the filtered query if part of a bulk edit was offscreen.
    if (!removed.size || removed.size !== expected) return false;
    let shift = 0;
    for (const page of pages) {
      const start = page.start;
      const before = shift;
      page.start -= shift;
      for (let i = start; i < start + page.count; i++) {
        if (removed.has(i)) {
          shift++;
          continue;
        }
        if (shift) {
          if (slots[i] || slots[i - shift]) slots[i - shift] = slots[i];
          if (view === "wall") ratios[i - shift] = ratios[i];
        }
      }
      page.count -= shift - before;
      if (!page.count) resident.delete(page);
      else if (resident.has(page)) page.last = slots[page.start + page.count - 1]!.path;
    }
    slots.length -= shift;
    if (view === "wall") ratios.length -= shift;
    cache.total -= shift;
    shift = 0;
    for (const group of groups) {
      const start = group.start;
      const before = shift;
      group.start -= shift;
      for (let i = start; i < start + group.count; i++) if (removed.has(i)) shift++;
      group.count -= shift - before;
    }
    for (const ranges of [pages, groups]) {
      let write = 0;
      for (const entry of ranges) if (entry.count) ranges[write++] = entry;
      ranges.length = write;
    }
    return true;
  }
  return { cache, append, show, range, remove };
}
