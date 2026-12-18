<script setup lang="ts">
import { computed, ref, onMounted, onUnmounted, watch } from "vue";
import { FolderClosed, ChevronRight, TriangleAlert } from "@lucide/vue";
import { mediaUrl, type GalleryItem } from "../../shared/library";
import { displaySettings } from "../display";
import type { Library } from "../library";
import { useNavigation } from "../navigation";
import type { useSelection } from "../selection";
import MediaTiles from "./MediaTiles.vue";

const props = defineProps<{ library: Library; selection: ReturnType<typeof useSelection> }>();
const emit = defineEmits<{ open: [item: GalleryItem] }>();
const { route, navigate, folderHref, followFolder, clearFilters, toggleFavorites } =
  useNavigation();
const { wall, layout } = displaySettings();
const {
  media,
  folders,
  loading,
  error,
  total,
  filtered,
  indexStatus,
  loadFolder,
  next,
  loadingMore,
  loadMoreError,
  loadMore,
} = props.library;
const grouped = computed(
  () => route.value.view === "walk" || (route.value.view === "folders" && filtered.value),
);
const groups = computed(() => {
  if (route.value.view === "wall" || !media.value.length) return [];
  if (!grouped.value) return [{ folder: route.value.folder, items: media.value }];
  const sections: { folder: string; items: GalleryItem[] }[] = [];
  for (const item of media.value) {
    const previous = sections.at(-1);
    if (previous?.folder === item.folder) previous.items.push(item);
    else sections.push({ folder: item.folder, items: [item] });
  }
  return sections;
});
const sentinel = ref<HTMLElement | null>(null);
let visibility: IntersectionObserver | undefined;
onMounted(() => {
  visibility = new IntersectionObserver(
    (entries) => {
      if (entries.some((entry) => entry.isIntersecting) && !loadMoreError.value) void loadMore();
    },
    { rootMargin: "400px" },
  );
  if (sentinel.value) visibility.observe(sentinel.value);
});
onUnmounted(() => visibility?.disconnect());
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
  <div v-if="loading" class="notice" role="status">
    <span class="loading loading-spinner loading-sm" aria-hidden="true"></span> Loading library…
  </div>
  <div v-else-if="error" class="notice" role="alert">
    <TriangleAlert :size="23" />
    <h2>{{ error }}</h2>
    <p v-if="error === 'No media folder has been configured.'">
      Set <code>IMAGE_WALKER_LIBRARY</code> to the server’s media folder in <code>.env</code>, then
      restart Image Walker.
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
      Copy images or videos into {{ route.folder ? "this folder" : "the library folder" }} on the
      server.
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
              >{{ folder.count.toLocaleString() }} {{ folder.count === 1 ? "item" : "items" }}</span
            >
          </span>
          <ChevronRight :size="15" aria-hidden="true" />
        </span>
      </a>
    </section>
    <section
      v-if="route.view === 'wall' && media.length"
      aria-label="Media wall"
      class="media-wall"
      :ref="(element) => (wall = element as HTMLElement)"
      :class="{ masonry: layout }"
      :style="{ height: layout?.height }"
    >
      <MediaTiles :items="media" :selection="selection" wall @open="emit('open', $event)" />
    </section>
    <section
      v-for="group in groups"
      :key="group.folder"
      class="media-section"
      :aria-label="grouped ? undefined : 'Media'"
    >
      <h2 v-if="!grouped && folders.length">In this folder</h2>
      <h2 v-else-if="grouped">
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
        <MediaTiles :items="group.items" :selection="selection" @open="emit('open', $event)" />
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
</template>
