import { computed, onMounted, onUnmounted, ref, type Ref } from "vue";
import { pageCache, type Slot, type Checkpoints } from "./page-cache";
import { libraryFetch } from "../shared/roots";
import { galleryHref, type GalleryLocation } from "../shared/gallery-route";
import {
  hasMediaFilters,
  writeMediaFilters,
  type Folder,
  type GalleryItem,
  type GenerationIndexStatus,
  type LibraryPage,
  type LibraryView,
  type MediaFilters,
} from "../shared/library";

async function fetchPage(
  folder: string,
  view: LibraryView,
  signal: AbortSignal,
  filters: MediaFilters,
  cursor?: string,
  refresh = false,
) {
  const query = new URLSearchParams({ path: folder, view });
  writeMediaFilters(query, filters);
  if (cursor) query.set("cursor", cursor);
  if (refresh) query.set("refresh", "1");
  const response = await libraryFetch(`/api/library?${query}`, { signal });
  if (!response.ok) {
    const result = await response.json().catch(() => null);
    throw new Error(result?.message ?? "The library could not be loaded.");
  }
  return (await response.json()) as LibraryPage;
}

export type Library = ReturnType<typeof useLibrary>;

export function useLibrary(
  route: Ref<GalleryLocation>,
  hooks: {
    reconcile: (libraryId: string, signal: AbortSignal) => Promise<void>;
    refresh: () => void;
  },
) {
  const folders = ref<Folder[]>([]);
  const rootFolders = ref<Folder[]>([]);
  const media = ref<Slot[]>([]);
  const scannedAt = ref(0);
  let pages: ReturnType<typeof pageCache> | undefined;
  const historyCache = new Map<string, Checkpoints>();
  let currentKey = "";
  const pageError = ref("");
  let lastWindow: number[] = [];
  let lastPreview: number[] = [];
  async function show(indices: number[], preview = false) {
    if (preview) lastPreview = indices;
    else lastWindow = indices;
    const current = pages;
    try {
      await current?.show(indices, preview);
      return current === pages;
    } catch (cause) {
      if (current === pages) pageError.value = (cause as Error).message;
      return false;
    }
  }
  function retryPage() {
    pageError.value = "";
    void show(lastWindow);
    void show(lastPreview, true);
  }
  async function range(start: number, end: number, cancelled: () => boolean) {
    const current = pages;
    const result = await current?.range(start, end, cancelled);
    if (current !== pages || !result) throw Error("Selection changed.");
    return result;
  }
  const libraryId = ref("");
  const total = ref(0);
  const indexStatus = ref<GenerationIndexStatus | null>(null);
  const filtered = computed(() => hasMediaFilters(route.value.filters));
  const serverFolder = ref("");
  const next = ref<string | null>(null);
  const loading = ref(false);
  const loadingMore = ref(false);
  const error = ref("");
  const loadMoreError = ref("");
  let request: AbortController | undefined;
  let statusTimer: number | undefined;
  let statusRequest: AbortController | undefined;
  function pollIndex() {
    statusRequest?.abort();
    window.clearTimeout(statusTimer);
    if (!indexStatus.value?.running) return;

    statusTimer = window.setTimeout(async () => {
      const task = new AbortController();
      statusRequest = task;
      try {
        const response = await libraryFetch("/api/generation-index", { signal: task.signal });
        if (!response.ok) throw new Error("Index status unavailable");
        indexStatus.value = (await response.json()) as GenerationIndexStatus;
        if (!indexStatus.value.running && filtered.value) {
          hooks.refresh();
          return;
        }
      } catch {
        if (task.signal.aborted) return;
      }
      if (!task.signal.aborted) pollIndex();
    }, 600);
  }

  async function loadFolder(refresh = false, restoreCount = 0) {
    statusRequest?.abort();
    window.clearTimeout(statusTimer);
    request?.abort();
    const task = new AbortController();
    request = task;
    const { folder, view, filters } = route.value;
    loading.value = true;
    loadingMore.value = false;
    error.value = "";
    serverFolder.value = "";
    loadMoreError.value = "";
    const key = galleryHref(route.value);
    if (currentKey !== key && pages && pages.cache.pages.length > 1) {
      historyCache.set(currentKey, pages.cache);
      if (historyCache.size > 2) historyCache.delete(historyCache.keys().next().value!);
    }
    currentKey = key;
    const saved = historyCache.get(key);
    historyCache.delete(key);
    pageError.value = "";
    pages = undefined;
    lastWindow = lastPreview = [];
    media.value = [];
    folders.value = [];
    next.value = null;
    try {
      const result = await fetchPage(folder, view, task.signal, filters, undefined, refresh);
      if (task.signal.aborted) return;
      if (libraryId.value !== result.libraryId) {
        libraryId.value = result.libraryId;
        rootFolders.value = [];
      }
      scannedAt.value = result.scannedAt;
      await hooks.reconcile(result.libraryId, task.signal);
      if (task.signal.aborted) return;
      folders.value = result.folders;
      const last = saved?.pages.at(-1);
      const restore =
        last &&
        saved &&
        saved.libraryId === result.libraryId &&
        saved.snapshot === result.snapshot &&
        saved.total === result.total &&
        last.start + last.count === restoreCount &&
        saved.pages[0].count === result.items.length &&
        saved.pages[0].last === result.items.at(-1)?.path;
      pages = pageCache(
        media.value,
        view,
        result,
        (cursor) => fetchPage(folder, view, task.signal, filters, cursor),
        restore ? saved : undefined,
      );
      total.value = result.total;
      indexStatus.value = result.generationIndex;
      pollIndex();
      serverFolder.value = result.location;
      next.value = pages.cache.next;
      if (!folder && view === "folders" && !hasMediaFilters(filters))
        rootFolders.value = result.folders;
    } catch (cause) {
      if (!task.signal.aborted) error.value = (cause as Error).message;
    } finally {
      if (!task.signal.aborted) loading.value = false;
    }
  }

  let pendingPage: Promise<void> | undefined;
  function loadMore() {
    if (loadingMore.value) return pendingPage;
    pendingPage = fetchMore();
    return pendingPage;
  }
  async function fetchMore() {
    if (!next.value || loading.value || loadingMore.value || !request) return;
    loadingMore.value = true;
    loadMoreError.value = "";
    const task = request;
    const { folder, view, filters } = route.value;
    try {
      const result = await fetchPage(folder, view, task.signal, filters, next.value);
      if (task.signal.aborted) return;
      if (result.libraryId !== libraryId.value) return void loadFolder();
      scannedAt.value = result.scannedAt;
      if (
        !pages ||
        result.snapshot !== pages.cache.snapshot ||
        (result.total !== pages.cache.total && !indexStatus.value?.running)
      )
        return void loadFolder();
      pages.append(result, next.value);
      next.value = result.next;
    } catch {
      if (!task.signal.aborted) loadMoreError.value = "More items could not be loaded.";
    } finally {
      if (!task.signal.aborted) loadingMore.value = false;
    }
  }

  onMounted(() => void loadFolder());
  onUnmounted(() => {
    request?.abort();
    statusRequest?.abort();
    window.clearTimeout(statusTimer);
  });

  return {
    folders,
    rootFolders,
    scannedAt,
    media,
    show,
    range,
    retryPage,
    pageError,
    removeItems: (matches: (item: GalleryItem) => boolean, count: number) =>
      pages?.remove(matches, count),
    get geometry() {
      return pages?.cache;
    },

    libraryId,
    total,
    indexStatus,
    filtered,
    serverFolder,
    next,
    loading,
    loadingMore,
    error,
    loadMoreError,
    loadFolder,
    loadMore,
    get signal() {
      return request?.signal;
    },
  };
}
