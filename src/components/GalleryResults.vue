<script setup lang="ts">
import { ref, onMounted, onUnmounted, watch } from "vue";
import { FolderClosed, TriangleAlert } from "@lucide/vue";
import { type GalleryItem } from "../../shared/library";

import type { Library } from "../library";
import { useNavigation } from "../navigation";
import type { useSelection } from "../selection";
import FolderCards from "./FolderCards.vue";
import MediaTiles from "./MediaTiles.vue";

const props = defineProps<{ library: Library; selection: ReturnType<typeof useSelection> }>();
const emit = defineEmits<{ open: [item: GalleryItem] }>();
const { route, navigate, clearFilters, toggleFavorites } = useNavigation();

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
    <FolderCards v-if="folders.length" :folders="folders" />
    <MediaTiles
      v-if="media.length"
      :library="library"
      :selection="selection"
      @open="emit('open', $event)"
    />
    <div v-if="library.pageError.value" class="action-bar" role="alert">
      {{ library.pageError.value }}
      <button type="button" class="btn btn-sm" @click="library.retryPage">Retry</button>
      <button type="button" class="btn btn-sm" @click="loadFolder(true)">Refresh library</button>
    </div>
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
