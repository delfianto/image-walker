import { computed, onMounted, onUnmounted, ref, watch, type Ref } from "vue";
import { libraryFetch } from "../shared/roots";
import type { GalleryLocation } from "../shared/gallery-route";
import {
  hasMediaFilters,
  writeMediaFilters,
  type Folder,
  type GenerationIndexStatus,
  type LibraryPage,
  type LibraryView,
  type MediaFilters,
  type GalleryItem,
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
  const media = ref<GalleryItem[]>([]);
  const scannedAt = ref(0);
  // Page appends update this set incrementally. Replacing the list (for
  // example, after removing a favorite) resets it to the new membership.
  let loaded = new Set<string>();
  watch(
    media,
    (items) => {
      loaded = new Set(items.map((item) => item.path));
    },
    { flush: "sync" },
  );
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

  async function loadFolder(refresh = false) {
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
      media.value = result.items;
      total.value = result.total;
      indexStatus.value = result.generationIndex;
      pollIndex();
      serverFolder.value = result.location;
      next.value = result.next;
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
      media.value.push(...result.items.filter((item) => !loaded.has(item.path)));
      for (const item of result.items) loaded.add(item.path);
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
