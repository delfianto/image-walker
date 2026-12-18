<script setup lang="ts">
import { libraryFetch } from "../shared/roots";

import {
  ArrowLeft,
  ChevronRight,
  FolderClosed,
  Folders,
  Images,
  Heart,
  ChartColumn,
  Copy,
  History,
  BookOpen,
  Boxes,
  Search,
  Tags,
  PanelLeft,
  LayoutGrid,
  Info,
  Layers2,
  RefreshCw,
  TriangleAlert,
} from "@lucide/vue";
import { computed, onMounted, onUnmounted, ref, watch } from "vue";
import { galleryHref, readGalleryLocation } from "../shared/gallery-route";
import {
  hasMediaFilters,
  mediaUrl,
  writeMediaFilters,
  type Folder,
  type GenerationIndexStatus,
  type LibraryPage,
  type LibraryView,
  type MediaFilters,
  type GalleryItem as MediaItem,
} from "../shared/library";
import GenerationFilters from "./components/GenerationFilters.vue";
import MediaCard from "./components/MediaCard.vue";
import MediaPreview from "./components/MediaPreview.vue";
import DisplayMenu from "./components/DisplayMenu.vue";
import { useDisplay } from "./display";
import { useKeys } from "./review";
import { provideWorkspace } from "./workspace";
import Workspace from "./components/Workspace.vue";
import LibrarySwitcher from "./components/LibrarySwitcher.vue";
import Comparison from "./components/Comparison.vue";
import { checkItems, useSelection } from "./selection";
import { provideFavorites } from "./favorites";
import FavoriteError from "./components/FavoriteError.vue";
import ThemeToggle from "./components/ThemeToggle.vue";

const views = [
  { value: "folders", label: "Folders", icon: Folders },
  { value: "walk", label: "Feed", icon: Layers2 },
  { value: "wall", label: "Wall", icon: LayoutGrid },
] as const;

function readLocation() {
  const url = new URL(location.href);
  const current = readGalleryLocation(url);
  const canonical = galleryHref(current);
  if (url.pathname + url.search !== canonical) {
    history.replaceState(history.state, "", canonical + url.hash);
  }
  return current;
}

const route = ref(readLocation());
const folders = ref<Folder[]>([]);
const rootFolders = ref<Folder[]>([]);
const media = ref<MediaItem[]>([]);
const { wall, layout, collapsed, size, hearts } = useDisplay(
  computed(() => route.value.view),
  media,
);
const libraryId = ref("");
const { selected, notice, toggle, clear, selectLoaded, reconcile } = useSelection(media);
const pins = ref<MediaItem[]>([]);
const labels = ref(new Map<string, string>());
watch(
  () => pins.value.map((item) => item.path),
  (paths) => {
    for (const path of labels.value.keys()) if (!paths.includes(path)) labels.value.delete(path);
    const used = new Set(labels.value.values());
    const free = ["A", "B", "C", "D"].filter((label) => !used.has(label));
    for (const path of paths) if (!labels.value.has(path)) labels.value.set(path, free.shift()!);
  },
  { flush: "pre" },
);
const comparing = ref(false);
const pinError = ref("");
const canCompare = computed(
  () =>
    selected.size >= 2 &&
    selected.size <= 4 &&
    [...selected.values()].every((item) => item.kind === "image"),
);
function removePin(item: MediaItem) {
  comparing.value = false;
  pins.value = pins.value.filter((entry) => entry.path !== item.path);
}
function pin(item: MediaItem) {
  if (pins.value.some((entry) => entry.path === item.path)) removePin(item);
  else if (pins.value.length < 4) pins.value.push(item);
}
async function openComparison(items = [...pins.value]) {
  const task = request;
  if (!task) return;
  pinError.value = "";
  try {
    const stale = await checkItems(items, libraryId.value, task.signal);
    if (task.signal.aborted || items.length < 2) return;
    if (stale.size) {
      pins.value = items.filter((item) => !stale.has(item.path));
      pinError.value = "A pinned file changed. Refresh and pin it again.";
      return;
    }
    pins.value = items;
    comparing.value = true;
  } catch (e) {
    if (!task.signal.aborted) pinError.value = (e as Error).message;
  }
}
const total = ref(0);
const indexStatus = ref<GenerationIndexStatus | null>(null);
const filtered = computed(() => hasMediaFilters(route.value.filters));
const serverFolder = ref("");
const folderInfo = ref<HTMLDialogElement | null>(null);
const next = ref<string | null>(null);
const loading = ref(false);
const loadingMore = ref(false);
const error = ref("");
const loadMoreError = ref("");
const previewIndex = ref(-1);
const sentinel = ref<HTMLElement | null>(null);
let request: AbortController | undefined;
let visibility: IntersectionObserver | undefined;
let statusTimer: number | undefined;
let statusRequest: AbortController | undefined;
let refreshAfterPreview = false;

const title = computed(() => route.value.folder.split("/").at(-1) || "Library");
const breadcrumbs = computed(() => {
  const parts = route.value.folder.split("/").filter(Boolean);
  return parts.map((name, index) => ({ name, path: parts.slice(0, index + 1).join("/") }));
});
const above = computed(() => breadcrumbs.value.at(-2)?.path ?? "");
const sourceItem = ref<MediaItem | null>(null);
const preview = computed(() =>
  previewIndex.value === -2 ? sourceItem.value : (media.value[previewIndex.value] ?? null),
);
const nearby = computed(() => {
  if (previewIndex.value < 0) return [];
  const start = Math.max(0, Math.min(previewIndex.value - 2, media.value.length - 5));
  return media.value.slice(start, start + 5);
});
const groups = computed(() => {
  const sections: { folder: string; items: MediaItem[] }[] = [];
  for (const item of media.value) {
    const previous = sections.at(-1);
    if (previous?.folder === item.folder) previous.items.push(item);
    else sections.push({ folder: item.folder, items: [item] });
  }
  return sections;
});
const countText = computed(() => {
  const items = `${total.value.toLocaleString()} ${total.value === 1 ? "item" : "items"}`;
  if (filtered.value)
    return `${total.value.toLocaleString()} ${total.value === 1 ? "match" : "matches"}`;
  if (route.value.view !== "folders" || !folders.value.length) return items;
  const subfolders = `${folders.value.length} ${folders.value.length === 1 ? "folder" : "folders"}`;
  return total.value ? `${subfolders} · ${items} here` : subfolders;
});

function folderHref(folder: string, view = route.value.view, filters = route.value.filters) {
  return galleryHref({ folder, view, filters });
}

function navigate(folder: string, view = route.value.view, filters = route.value.filters) {
  const href = folderHref(folder, view, filters);
  if (location.pathname + location.search === href) return;
  rememberScroll();
  history.pushState(null, "", href);
  route.value = readLocation();
}

function followFolder(
  event: MouseEvent,
  folder: string,
  view = route.value.view,
  filters = route.value.filters,
) {
  if (
    event.defaultPrevented ||
    event.button !== 0 ||
    event.altKey ||
    event.ctrlKey ||
    event.metaKey ||
    event.shiftKey
  )
    return;
  event.preventDefault();
  navigate(folder, view, filters);
}

const { open, panel, api, review } = provideWorkspace(
  libraryId,
  route,
  navigate,
  () => {
    if (preview.value) refreshAfterPreview = true;
    else void loadFolder();
  },
  (item) => {
    panel.value = "";
    sourceItem.value =
      media.value.find((entry) => entry.path === item.path && entry.revision === item.revision) ??
      item;
    previewIndex.value = -2;
  },
  (items) => {
    panel.value = "";
    void openComparison(items);
  },
);
const groupNames = ref<Record<string, string>>({});
watch(
  [route, libraryId, panel],
  async () => {
    if (libraryId.value && (route.value.filters.tag || route.value.filters.collection))
      try {
        const groups = await api<{ id: string; name: string }[]>("groups");
        groupNames.value = Object.fromEntries(groups.map((g) => [g.id, g.name]));
      } catch {
        groupNames.value = {};
      }
  },
  { immediate: true },
);
const { save, busy, failure } = provideFavorites(
  () => libraryId.value,
  (batch, state, bulk) => {
    const revisions = new Map(batch.map((item) => [item.path, item.revision]));
    const matches = (item: MediaItem) => revisions.get(item.path) === item.revision;
    for (const item of [...batch, ...pins.value, ...media.value, ...selected.values()])
      if (matches(item)) item.favorite = state;
    if (bulk) for (const item of selected.values()) if (matches(item)) selected.delete(item.path);
    if (!state && route.value.filters.favorite) {
      const current = preview.value;
      const before = media.value.length;
      media.value = media.value.filter((item) => !matches(item));
      total.value -= before - media.value.length;
      if (current && previewIndex.value >= 0)
        previewIndex.value = matches(current)
          ? Math.min(previewIndex.value, media.value.length - 1)
          : media.value.indexOf(current);
      if (next.value) void loadMore();
    }
  },
);
useKeys(review.shortcuts, (key, path) => {
  const item = preview.value ?? media.value.find((i) => i.path === path);
  if (!item) return;
  const report = (value: string) => {
    if (preview.value) review.status.value = value;
    else notice.value = value;
  };
  if (key === "i" && preview.value)
    document.querySelector<HTMLButtonElement>(".preview-detail-toggle")?.click();
  if (key === "f" && !busy.value)
    void save([item], !item.favorite).then(() =>
      report(failure.value || (item.favorite ? "Favorited" : "Removed favorite")),
    );
  if (key === "c" && item.kind === "image") {
    pin(item);
    report(pins.value.length + " pinned");
  }
  if (/^[1-5]$/.test(key)) {
    const stars = Number(key);
    void api("rate", { items: [{ path: item.path, revision: item.revision }], stars })
      .then(() => {
        item.rating = stars;
        report("Rated " + stars + " stars");
        if (
          route.value.filters.rating ||
          route.value.filters.rules?.some((r) => r.field === "rating")
        ) {
          if (preview.value) refreshAfterPreview = true;
          else void loadFolder();
        }
      })
      .catch((e) => report(e.message));
  }
});
function toggleFavorites() {
  updateFilters({ ...route.value.filters, favorite: !route.value.filters.favorite });
}

function updateFilters(filters: MediaFilters) {
  navigate(route.value.folder, route.value.view, filters);
}

function clearFilters() {
  updateFilters({ prompt: "", facets: {} });
}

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
        if (preview.value) refreshAfterPreview = true;
        else void loadFolder();
        return;
      }
    } catch {
      if (task.signal.aborted) return;
    }
    if (!task.signal.aborted) pollIndex();
  }, 600);
}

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

async function loadFolder(refresh = false) {
  refreshAfterPreview = false;
  request?.abort();
  const task = new AbortController();
  request = task;
  const { folder, view, filters } = route.value;
  loading.value = true;
  loadingMore.value = false;
  error.value = "";
  serverFolder.value = "";
  loadMoreError.value = "";
  previewIndex.value = -1;
  media.value = [];
  folders.value = [];
  next.value = null;
  try {
    const result = await fetchPage(folder, view, task.signal, filters, undefined, refresh);
    if (task.signal.aborted) return;
    if (libraryId.value !== result.libraryId) {
      panel.value = "";
      clear(false);
      pins.value = [];
      comparing.value = false;
      pinError.value = "";
      failure.value = "";
      libraryId.value = result.libraryId;
      rootFolders.value = [];
    }
    await reconcile(result.libraryId, task.signal);
    const stale = await checkItems(pins.value, result.libraryId, task.signal);
    if (!task.signal.aborted && stale.size) {
      pins.value = pins.value.filter((item) => !stale.has(item.path));
      pinError.value = "A changed or missing image was unpinned.";
    }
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
    else if (!rootFolders.value.length) {
      const topLevel = await fetchPage("", "folders", task.signal, {
        prompt: "",
        facets: {},
      }).catch(() => null);
      if (topLevel && !task.signal.aborted) rootFolders.value = topLevel.folders;
    }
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
    const loaded = new Set(media.value.map((item) => item.path));
    media.value.push(...result.items.filter((item) => !loaded.has(item.path)));
    next.value = result.next;
  } catch {
    if (!task.signal.aborted) loadMoreError.value = "More items could not be loaded.";
  } finally {
    if (!task.signal.aborted) loadingMore.value = false;
  }
}

let restoring = false;
let scrollTimer: number | undefined;
function rememberScroll() {
  window.clearTimeout(scrollTimer);
  if (!loading.value && !restoring)
    history.replaceState({ top: window.scrollY, count: media.value.length }, "");
}
function savePosition() {
  window.clearTimeout(scrollTimer);
  scrollTimer = window.setTimeout(rememberScroll, 160);
}
function restoreLocation() {
  window.clearTimeout(scrollTimer);
  route.value = readLocation();
}

async function advanceSlide(signal: AbortSignal): Promise<"next" | "end" | "error"> {
  const current = preview.value;
  let index = previewIndex.value + 1;
  while (current && preview.value === current && !signal.aborted) {
    while (index < media.value.length) {
      if (media.value[index].kind === "image") {
        previewIndex.value = index;
        return "next";
      }
      index++;
    }
    if (!next.value) return "end";
    await loadMore();
    if (loadMoreError.value) return "error";
  }
  return "end";
}
async function stepPreview(delta: number) {
  const current = preview.value;
  const target = previewIndex.value + delta;
  if (target >= media.value.length && next.value) await loadMore();
  if (preview.value === current && current && target >= 0 && target < media.value.length) {
    previewIndex.value = target;
  }
}

function openPreview(item: MediaItem) {
  previewIndex.value = media.value.indexOf(item);
}

onMounted(() => {
  history.scrollRestoration = "manual";
  window.addEventListener("scroll", savePosition);
  window.addEventListener("popstate", restoreLocation);
  visibility = new IntersectionObserver(
    (entries) => {
      if (entries.some((entry) => entry.isIntersecting) && !loadMoreError.value) void loadMore();
    },
    { rootMargin: "400px" },
  );
  if (sentinel.value) visibility.observe(sentinel.value);
  void loadFolder();
});

onUnmounted(() => {
  window.removeEventListener("scroll", savePosition);
  window.clearTimeout(scrollTimer);
  history.scrollRestoration = "auto";
  window.removeEventListener("popstate", restoreLocation);
  visibility?.disconnect();
  request?.abort();
  statusRequest?.abort();
  window.clearTimeout(statusTimer);
});

watch(route, async (current) => {
  clear(false);
  comparing.value = false;
  const position = history.state;
  restoring = !!position?.top;
  window.scrollTo({ top: 0 });
  await loadFolder();
  if (route.value !== current || !restoring) return;
  while (
    next.value &&
    media.value.length < position.count &&
    !loadingMore.value &&
    !loadMoreError.value
  ) {
    await loadMore();
    if (route.value !== current) return;
  }
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      if (route.value !== current) return;
      window.scrollTo(0, position.top);
      restoring = false;
    }),
  );
});
watch(previewIndex, (index) => {
  if (index === -1) sourceItem.value = null;
  if (index === -1 && refreshAfterPreview) void loadFolder();
});
watch(
  [sentinel, next],
  ([current], [previous]) => {
    if (previous) visibility?.unobserve(previous);
    if (current) visibility?.observe(current);
  },
  { flush: "post" },
);
</script>

<template>
  <a class="skip-link" href="#library-content">Skip to library</a>
  <div
    class="app-layout"
    :class="{ collapsed, 'hide-hearts': !hearts }"
    :style="{ '--density': size / 100 }"
  >
    <aside class="sidebar" aria-label="Gallery sidebar">
      <a
        class="brand"
        :href="galleryHref({ folder: '', view: 'folders', filters: { prompt: '', facets: {} } })"
        aria-label="Image Walker home"
        title="Image Walker home"
        @click="followFolder($event, '', 'folders', { prompt: '', facets: {} })"
      >
        <span class="brand-mark"><Images :size="17" :stroke-width="1.9" /></span>
        <span class="brand-name">Image Walker</span>
      </a>

      <LibrarySwitcher />
      <div class="view-toggle" role="group" aria-label="Library view">
        <button
          v-for="view in views"
          :key="view.value"
          type="button"
          :aria-label="view.label"
          :title="view.label"
          :aria-pressed="route.view === view.value"
          @click="navigate(route.folder, view.value)"
        >
          <component :is="view.icon" :size="17" aria-hidden="true" />
          <span class="view-label">{{ view.label }}</span>
        </button>
        <button
          aria-label="Favorites"
          title="Favorites"
          :aria-pressed="!!route.filters.favorite"
          @click="toggleFavorites"
        >
          <Heart :size="17" /><span class="view-label">Favorites</span>
        </button>
        <button
          aria-label="Organize"
          title="Tags, ratings and collections"
          @click="open('Organize', [...selected.values()])"
        >
          <Tags :size="17" /><span class="view-label">Organize</span>
        </button>
        <button
          aria-label="Advanced search"
          title="Advanced search"
          @click="open('Advanced search')"
        >
          <Search :size="17" /><span class="view-label">Advanced search</span>
        </button>
        <button aria-label="Models" title="Models" @click="open('Models')">
          <Boxes :size="17" /><span class="view-label">Models</span>
        </button>
        <button aria-label="Prompts" title="Prompts" @click="open('Prompts')">
          <BookOpen :size="17" /><span class="view-label">Prompts</span>
        </button>
        <button
          aria-label="Recently viewed"
          title="Recently viewed"
          @click="open('Recently viewed')"
        >
          <History :size="17" /><span class="view-label">Recently viewed</span>
        </button>
        <button aria-label="Duplicates" title="Duplicates" @click="open('Duplicates')">
          <Copy :size="17" /><span class="view-label">Duplicates</span>
        </button>
        <button aria-label="Analytics" title="Analytics" @click="open('Analytics')">
          <ChartColumn :size="17" /><span class="view-label">Analytics</span>
        </button>
      </div>

      <nav v-if="rootFolders.length" class="folder-nav" aria-label="Library folders">
        <a
          class="sidebar-root"
          :href="folderHref('', 'folders')"
          :aria-current="!route.folder ? 'page' : undefined"
          @click="followFolder($event, '', 'folders')"
        >
          <Images :size="17" /> All folders
        </a>
        <ul>
          <li v-for="folder in rootFolders" :key="folder.path">
            <a
              class="sidebar-folder"
              :href="folderHref(folder.path, 'folders')"
              :aria-current="route.folder === folder.path ? 'page' : undefined"
              :data-active="route.folder.startsWith(folder.path + '/')"
              :title="folder.name"
              @click="followFolder($event, folder.path, 'folders')"
            >
              <FolderClosed :size="16" /> <span>{{ folder.name }}</span>
            </a>
          </li>
        </ul>
      </nav>

      <div class="sidebar-footer">
        <button
          class="theme-toggle collapse-button"
          :aria-label="collapsed ? 'Expand sidebar' : 'Collapse sidebar'"
          :title="collapsed ? 'Expand sidebar' : 'Collapse sidebar'"
          @click="collapsed = !collapsed"
        >
          <PanelLeft :size="17" /><span>Collapse sidebar</span>
        </button>
        <ThemeToggle />
      </div>
    </aside>

    <main
      id="library-content"
      tabindex="-1"
      class="main-content"
      :class="{ 'is-wall': route.view === 'wall' }"
      :aria-busy="loading"
    >
      <nav v-if="breadcrumbs.length" class="trail" aria-label="Breadcrumb">
        <a
          class="btn btn-sm btn-ghost btn-square"
          :href="folderHref(above)"
          aria-label="Back to parent folder"
          @click="followFolder($event, above)"
        >
          <ArrowLeft :size="17" />
        </a>
        <a :href="folderHref('')" @click="followFolder($event, '')">Library</a>
        <template v-for="(part, index) in breadcrumbs" :key="part.path">
          <ChevronRight :size="14" aria-hidden="true" />
          <span v-if="index === breadcrumbs.length - 1" aria-current="page">{{ part.name }}</span>
          <a v-else :href="folderHref(part.path)" @click="followFolder($event, part.path)">{{
            part.name
          }}</a>
        </template>
      </nav>
      <div class="page-heading">
        <h1>{{ title }}</h1>
        <span v-if="!loading && !error" class="item-count">{{ countText }}</span>
        <div v-if="serverFolder" class="library-actions">
          <button class="btn btn-ghost btn-sm" type="button" @click="folderInfo?.showModal()">
            <Info :size="16" /> <span>Folder info</span>
          </button>
          <button
            class="btn btn-ghost btn-sm btn-square"
            type="button"
            aria-label="Refresh library"
            title="Refresh library"
            @click="loadFolder(true)"
          >
            <RefreshCw :size="16" />
          </button>
        </div>
      </div>

      <FavoriteError v-if="!preview && !comparing" />
      <p v-if="route.filters.favorite" class="item-count">
        Favorites are shared across this library.
      </p>
      <GenerationFilters
        :names="groupNames"
        :folder="route.folder"
        :filters="route.filters"
        :status="indexStatus"
        @change="updateFilters"
        ><DisplayMenu :is-wall="route.view === 'wall'"
      /></GenerationFilters>

      <div v-if="loading" class="notice" role="status">
        <span class="loading loading-spinner loading-sm" aria-hidden="true"></span> Loading library…
      </div>
      <div v-else-if="error" class="notice" role="alert">
        <TriangleAlert :size="23" />
        <h2>{{ error }}</h2>
        <p v-if="error === 'No media folder has been configured.'">
          Set <code>IMAGE_WALKER_LIBRARY</code> to the server’s media folder in <code>.env</code>,
          then restart Image Walker.
        </p>
        <button class="btn btn-sm" type="button" @click="loadFolder(true)">Try again</button>
      </div>
      <div v-else-if="filtered && !total" class="notice">
        <h2>No matching media</h2>
        <template v-if="route.filters.favorite">
          <button class="btn btn-sm" @click="toggleFavorites">Clear favorites filter</button>
          <button v-if="route.folder" class="btn btn-sm" @click="navigate('')">
            Search entire library
          </button>
        </template>
        <p v-if="indexStatus?.running">More results may appear as metadata indexing finishes.</p>
        <button class="btn btn-sm" type="button" @click="clearFilters">Clear filters</button>
      </div>
      <div v-else-if="!folders.length && !total" class="notice">
        <FolderClosed :size="28" />
        <h2>{{ route.folder ? "This folder is empty" : "No media yet" }}</h2>
        <p>
          Copy images or videos into {{ route.folder ? "this folder" : "the library folder" }} on
          the server.
        </p>
        <button class="btn btn-sm" type="button" @click="loadFolder(true)">Reload library</button>
      </div>
      <template v-else>
        <section v-if="folders.length" aria-label="Folders" class="folder-grid">
          <a
            v-for="folder in folders"
            :key="folder.path"
            :href="folderHref(folder.path, 'folders')"
            class="folder-card"
            @click="followFolder($event, folder.path, 'folders')"
          >
            <span class="folder-cover">
              <FolderClosed :size="30" aria-hidden="true" />
              <img
                v-if="folder.cover"
                :src="mediaUrl('thumbnail', folder.cover)"
                alt=""
                loading="lazy"
                decoding="async"
                @error="($event.target as HTMLImageElement).hidden = true"
              />
            </span>
            <span class="folder-meta">
              <span class="folder-icon"><FolderClosed :size="15" aria-hidden="true" /></span>
              <span class="folder-label">
                <span class="folder-name" :title="folder.name">{{ folder.name }}</span>
                <span class="folder-count"
                  >{{ folder.count.toLocaleString() }}
                  {{ folder.count === 1 ? "item" : "items" }}</span
                >
              </span>
              <ChevronRight :size="15" aria-hidden="true" />
            </span>
          </a>
        </section>
        <section
          v-if="route.view === 'folders' && !filtered && media.length"
          aria-label="Media"
          class="media-section"
        >
          <h2 v-if="folders.length">In this folder</h2>
          <div class="media-grid">
            <MediaCard
              v-for="item in media"
              :key="item.path"
              :item="item"
              :selected="selected.has(item.path)"
              :selecting="selected.size > 0"
              @toggle="toggle(item, $event)"
              @open="openPreview(item)"
            />
          </div>
        </section>
        <section
          v-if="route.view === 'wall' && media.length"
          aria-label="Media wall"
          class="media-wall"
          :ref="(element) => (wall = element as HTMLElement)"
          :class="{ masonry: layout }"
          :style="{ height: layout?.height }"
        >
          <MediaCard
            v-for="(item, index) in media"
            :style="layout?.cells[index]"
            :key="item.path"
            :item="item"
            :selected="selected.has(item.path)"
            :selecting="selected.size > 0"
            @toggle="toggle(item, $event)"
            bare
            @open="openPreview(item)"
          />
        </section>
        <section
          v-for="group in route.view === 'walk' || (route.view === 'folders' && filtered)
            ? groups
            : []"
          :key="group.folder"
          class="media-section"
        >
          <h2>
            <span
              v-if="route.view === 'folders' && group.folder === route.folder"
              class="group-heading"
            >
              <FolderClosed :size="17" /> In this folder
            </span>
            <a
              v-else
              class="group-heading"
              :href="folderHref(group.folder, 'folders')"
              @click="followFolder($event, group.folder, 'folders')"
            >
              <FolderClosed :size="17" /> {{ group.folder || "Library" }}
              <ChevronRight :size="15" />
            </a>
          </h2>
          <div class="media-grid">
            <MediaCard
              v-for="item in group.items"
              :key="item.path"
              :item="item"
              :selected="selected.has(item.path)"
              :selecting="selected.size > 0"
              @toggle="toggle(item, $event)"
              @open="openPreview(item)"
            />
          </div>
        </section>
        <div v-if="next" class="pagination">
          <div
            v-if="route.view !== 'folders' && !loadMoreError"
            ref="sentinel"
            aria-hidden="true"
          ></div>
          <p v-if="loadMoreError" role="status">{{ loadMoreError }}</p>
          <button type="button" class="btn btn-sm" :disabled="loadingMore" @click="loadMore">
            {{ loadingMore ? "Loading…" : "Load more" }}
          </button>
        </div>
      </template>
      <p role="status" :class="notice ? 'selection-notice' : 'sr-only'">{{ notice }}</p>
      <div v-if="selected.size || pins.length || pinError" class="action-bar">
        <p role="alert" v-if="pinError">
          {{ pinError }} <button class="btn btn-xs" @click="pinError = ''">Dismiss</button>
        </p>
        <template v-if="pins.length">
          <button
            v-for="item in pins"
            :key="item.path"
            class="pin btn btn-sm"
            :aria-label="'Unpin ' + item.name"
            @click="removePin(item)"
          >
            <img :src="mediaUrl('thumbnail', item)" alt="" /><span>{{ item.name }}</span> ×
          </button>
          <button v-if="pins.length >= 2" class="btn btn-primary btn-sm" @click="openComparison()">
            Open comparison
          </button>
          <span v-else>Pin another image to compare</span>
        </template>
        <template v-if="selected.size">
          <button class="btn btn-sm" @click="open('Organize', [...selected.values()])">
            Organize selection
          </button>
          <button
            class="btn btn-sm"
            :disabled="!canCompare"
            @click="openComparison([...selected.values()])"
          >
            Compare
          </button>
          <span v-if="!canCompare">Select 2–4 images to compare</span>
          <button
            class="btn btn-sm"
            :disabled="busy"
            @click="save([...selected.values()], true, true)"
          >
            Add to favorites
          </button>
          <button
            class="btn btn-sm"
            :disabled="busy"
            @click="save([...selected.values()], false, true)"
          >
            Remove from favorites
          </button>
          <span aria-live="polite">{{ selected.size }} selected</span>
          <button class="btn btn-sm" @click="selectLoaded">Select loaded</button>
          <button class="btn btn-sm" @click="clear()">Clear selection</button></template
        >
      </div>
    </main>
  </div>
  <dialog ref="folderInfo" class="folder-info" aria-labelledby="folder-info-title">
    <h2 id="folder-info-title">Add files to {{ title }}</h2>
    <p>Copy images or videos into this folder on the server, then refresh the library.</p>
    <code>{{ serverFolder }}</code>
    <form method="dialog"><button class="btn btn-sm" type="submit">Done</button></form>
  </dialog>
  <Workspace />
  <MediaPreview
    :item="preview"
    :pins="pins"
    :advance="advanceSlide"
    @pin="pin"
    :nearby="previewIndex === -2 ? [] : nearby"
    :position="previewIndex === -2 ? 1 : previewIndex + 1"
    :total="previewIndex === -2 ? 1 : total"
    :previous="previewIndex > 0"
    :next="
      previewIndex !== -2 && (previewIndex + 1 < media.length || (Boolean(next) && !loadingMore))
    "
    @close="previewIndex = -1"
    @step="stepPreview"
    @select="openPreview"
  />
  <Comparison
    v-if="comparing"
    :items="pins"
    :labels="labels"
    @remove="removePin"
    @close="comparing = false"
  />
</template>
