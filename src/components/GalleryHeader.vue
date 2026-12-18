<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { ArrowLeft, ChevronRight, Info, RefreshCw } from "@lucide/vue";
import type { Library } from "../library";
import { useWorkspace } from "../workspace";
import { useNavigation } from "../navigation";
import GenerationFilters from "./GenerationFilters.vue";
import DisplayMenu from "./DisplayMenu.vue";
import FavoriteError from "./FavoriteError.vue";

const props = defineProps<{ library: Library; showFavoriteError: boolean }>();
const {
  libraryId,
  total,
  folders,
  filtered,
  loading,
  error,
  serverFolder,
  indexStatus,
  loadFolder,
} = props.library;
const { route, folderHref, followFolder, updateFilters } = useNavigation();
const { panel, api } = useWorkspace();
const folderInfo = ref<HTMLDialogElement | null>(null);
const title = computed(() => route.value.folder.split("/").at(-1) || "Library");
const breadcrumbs = computed(() => {
  const parts = route.value.folder.split("/").filter(Boolean);
  return parts.map((name, index) => ({ name, path: parts.slice(0, index + 1).join("/") }));
});
const above = computed(() => breadcrumbs.value.at(-2)?.path ?? "");
const countText = computed(() => {
  const items = `${total.value.toLocaleString()} ${total.value === 1 ? "item" : "items"}`;
  if (filtered.value)
    return `${total.value.toLocaleString()} ${total.value === 1 ? "match" : "matches"}`;
  if (route.value.view !== "folders" || !folders.value.length) return items;
  const subfolders = `${folders.value.length} ${folders.value.length === 1 ? "folder" : "folders"}`;
  return total.value ? `${subfolders} · ${items} here` : subfolders;
});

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
</script>

<template>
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

  <FavoriteError v-if="showFavoriteError" />
  <p v-if="route.filters.favorite" class="item-count">Favorites are shared across this library.</p>
  <GenerationFilters
    :names="groupNames"
    :folder="route.folder"
    :filters="route.filters"
    :status="indexStatus"
    @change="updateFilters"
    ><DisplayMenu :is-wall="route.view === 'wall'"
  /></GenerationFilters>
  <dialog ref="folderInfo" class="folder-info" aria-labelledby="folder-info-title">
    <h2 id="folder-info-title">Add files to {{ title }}</h2>
    <p>Copy images or videos into this folder on the server, then refresh the library.</p>
    <code>{{ serverFolder }}</code>
    <form method="dialog"><button class="btn btn-sm" type="submit">Done</button></form>
  </dialog>
</template>
