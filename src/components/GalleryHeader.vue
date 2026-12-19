<script setup lang="ts">
import { ArrowLeft, ChevronRight, FolderClosed, Info, RefreshCw, X } from "@lucide/vue";
import { computed, ref, watch } from "vue";
import type { Library } from "../library";
import { useNavigation } from "../navigation";
import { useWorkspace } from "../workspace";
import DisplayMenu from "./DisplayMenu.vue";
import FavoriteError from "./FavoriteError.vue";
import GenerationFilters from "./GenerationFilters.vue";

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

const { route, folderHref, followFolder, navigate, updateFilters } = useNavigation();
const { panel, api } = useWorkspace();
const folderInfo = ref<HTMLDialogElement | null>(null);

const isGallery = computed(
  () =>
    route.value.view === "folders" || route.value.view === "walk" || route.value.view === "wall",
);

const pageNames: Partial<Record<string, string>> = {
  collections: "Collections",
  history: "Recently viewed",
  models: "Models",
  prompts: "Prompts",
  duplicates: "Duplicates",
  analytics: "Analytics",
};

const isScopedPage = computed(
  () =>
    route.value.view === "models" ||
    route.value.view === "duplicates" ||
    route.value.view === "analytics",
);

const hasCardDensity = computed(() => route.value.view !== "analytics");

const folderTitle = computed(() => route.value.folder.split("/").at(-1) || "Library");

const title = computed(() => {
  if (isGallery.value) return folderTitle.value;
  return pageNames[route.value.view] ?? folderTitle.value;
});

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

function clearPageScope() {
  navigate("", route.value.view, { prompt: "", facets: {} });
}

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
  <nav v-if="isGallery && breadcrumbs.length" class="trail" aria-label="Breadcrumb">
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
    <span v-if="isGallery && !loading && !error" class="item-count">{{ countText }}</span>

    <button
      v-if="isScopedPage && (route.folder || filtered)"
      type="button"
      class="filter-chip scope-reset-chip"
      title="Clear folder and filter scope to view entire library"
      @click="clearPageScope"
    >
      <FolderClosed :size="13" aria-hidden="true" />
      <span>
        Scoped to {{ route.folder || "active filters" }}
        <template v-if="route.folder && filtered"> + filters</template>
      </span>
      <X :size="13" aria-hidden="true" />
    </button>

    <div v-if="serverFolder" class="library-actions">
      <DisplayMenu v-if="!isGallery && hasCardDensity" :is-wall="false" />
      <button
        v-if="isGallery"
        class="btn btn-ghost btn-sm"
        type="button"
        @click="folderInfo?.showModal()"
      >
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
  <p v-if="isGallery && route.filters.favorite" class="item-count mb-2">
    Favorites are shared across this library.
  </p>

  <GenerationFilters
    v-if="isGallery"
    :names="groupNames"
    :folder="route.folder"
    :filters="route.filters"
    :status="indexStatus"
    @change="updateFilters"
  >
    <DisplayMenu :is-wall="route.view === 'wall'" />
  </GenerationFilters>

  <dialog ref="folderInfo" class="folder-info" aria-labelledby="folder-info-title">
    <h2 id="folder-info-title">Add files to {{ folderTitle }}</h2>
    <p>Copy images or videos into this folder on the server, then refresh the library.</p>
    <code>{{ serverFolder }}</code>
    <form method="dialog"><button class="btn btn-sm" type="submit">Done</button></form>
  </dialog>
</template>
