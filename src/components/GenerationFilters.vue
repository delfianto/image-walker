<script setup lang="ts">
import { libraryFetch } from "../../shared/roots";

import {
  Folders,
  Heart,
  Layers2,
  LayoutGrid,
  ListFilter,
  Search,
  SlidersHorizontal,
  X,
} from "@lucide/vue";
import { computed, ref, watch } from "vue";
import {
  facetKinds,
  writeMediaFilters,
  type FacetKind,
  type FacetOption,
  type GenerationIndexStatus,
  type MediaFilters,
  type MediaGalleryView,
} from "../../shared/library";
import { useNavigation } from "../navigation";
import { useWorkspace } from "../workspace";

const props = defineProps<{
  folder: string;
  filters: MediaFilters;
  names: Record<string, string>;
  status: GenerationIndexStatus | null;
}>();
const emit = defineEmits<{ change: [filters: MediaFilters] }>();
const labels: Record<FacetKind, string> = {
  model: "Models",
  lora: "LoRAs",
  sampler: "Samplers",
  workflow: "Workflows",
  source: "Sources",
};

const mediaTypes = [
  { label: "Both", kind: undefined },
  { label: "Images", kind: "image" },
  { label: "Videos", kind: "video" },
] as const;

const galleryModes: ReadonlyArray<{
  value: MediaGalleryView;
  label: string;
  icon: typeof Folders;
}> = [
  { value: "folders", label: "Folders", icon: Folders },
  { value: "walk", label: "Feed", icon: Layers2 },
  { value: "wall", label: "Wall", icon: LayoutGrid },
];

const { route, navigate, toggleFavorites } = useNavigation();
const { open: openWorkspacePanel } = useWorkspace();

const prompt = ref(props.filters.prompt);
const dialog = ref<HTMLDialogElement | null>(null);
const optionList = ref<HTMLElement | null>(null);
const open = ref(false);
const kind = ref<FacetKind>("model");
const draft = ref<MediaFilters["facets"]>({});
const contains = ref("");
const options = ref<FacetOption[]>([]);
const loading = ref(false);
const failed = ref(false);
const retry = ref(0);
const choices = computed(() => {
  const selected = (draft.value[kind.value] ?? []).filter((name) =>
    name.toLocaleLowerCase().includes(contains.value.trim().toLocaleLowerCase()),
  );
  const shown = new Set(options.value.map((option) => option.name));
  return [
    ...selected.filter((name) => !shown.has(name)).map((name) => ({ name, count: null })),
    ...options.value,
  ];
});
const selected = computed(() =>
  facetKinds.flatMap((kind) => (props.filters.facets[kind] ?? []).map((name) => ({ kind, name }))),
);

watch(
  () => props.filters.prompt,
  (value) => {
    prompt.value = value;
  },
);
watch(
  () => props.folder,
  () => {
    if (dialog.value?.open) dialog.value.close();
  },
);
watch(
  [
    open,
    kind,
    contains,
    draft,
    () => props.status?.running,
    () => props.filters.prompt,
    () => props.filters.kind,
    retry,
  ],
  (_, previous, onCleanup) => {
    if (!open.value) return;
    const task = new AbortController();
    failed.value = false;
    loading.value = true;
    const searchChanged = previous?.[2] !== contains.value;
    if (!previous?.[0] || previous[1] !== kind.value || searchChanged) {
      options.value = [];
      if (optionList.value) optionList.value.scrollTop = 0;
    }
    const timer = window.setTimeout(
      async () => {
        const query = new URLSearchParams({
          path: props.folder,
          kind: kind.value,
          contains: contains.value,
        });
        writeMediaFilters(query, { ...props.filters, facets: draft.value });
        try {
          const response = await libraryFetch(`/api/facets?${query}`, { signal: task.signal });
          if (!response.ok) throw new Error("Filters unavailable");
          options.value = (await response.json()) as FacetOption[];
        } catch {
          if (!task.signal.aborted) failed.value = true;
        } finally {
          if (!task.signal.aborted) loading.value = false;
        }
      },
      previous?.[1] === kind.value && searchChanged && contains.value ? 120 : 0,
    );
    onCleanup(() => {
      window.clearTimeout(timer);
      task.abort();
    });
  },
);

function searchPrompts() {
  const value = prompt.value.trim().slice(0, 240);
  prompt.value = value;
  emit("change", { ...props.filters, prompt: value });
}

function showFilters() {
  draft.value = { ...props.filters.facets };
  contains.value = "";
  open.value = true;
  dialog.value?.showModal();
}

function selectKind(value: FacetKind) {
  kind.value = value;
  contains.value = "";
}

function toggleValue(name: string) {
  const current = draft.value[kind.value] ?? [];
  if (!current.includes(name) && current.length >= 20) return;
  draft.value = {
    ...draft.value,
    [kind.value]: current.includes(name)
      ? current.filter((value) => value !== name)
      : [...current, name],
  };
}

function removeValue(kind: FacetKind, name: string) {
  const values = props.filters.facets[kind] ?? [];
  emit("change", {
    ...props.filters,
    facets: { ...props.filters.facets, [kind]: values.filter((value) => value !== name) },
  });
}

function clear() {
  prompt.value = "";
  emit("change", { prompt: "", facets: {} });
}

function apply() {
  emit("change", { ...props.filters, facets: draft.value });
  dialog.value?.close();
}
</script>

<template>
  <div class="generation-controls">
    <div class="generation-toolbar">
      <form
        class="prompt-search"
        role="search"
        aria-label="Search generation prompts"
        @submit.prevent="searchPrompts"
      >
        <label class="sr-only" for="prompt-search">Search prompts</label>
        <input
          id="prompt-search"
          v-model="prompt"
          type="search"
          placeholder="Search prompts…"
          maxlength="240"
          @search="!prompt && searchPrompts()"
        />
        <button
          class="btn btn-ghost btn-sm btn-square"
          type="submit"
          aria-label="Search prompts"
          title="Search prompts"
        >
          <Search :size="15" />
        </button>
        <button
          class="btn btn-ghost btn-sm btn-square prompt-advanced-btn"
          type="button"
          aria-label="Advanced search and saved queries"
          title="Advanced search and saved queries"
          @click="openWorkspacePanel('Advanced search')"
        >
          <SlidersHorizontal :size="15" />
        </button>
      </form>

      <button
        class="btn btn-sm filter-trigger"
        type="button"
        aria-haspopup="dialog"
        @click="showFilters"
      >
        <ListFilter :size="15" /> Filters
        <span v-if="selected.length">({{ selected.length }})</span>
      </button>

      <div class="media-type-toggle" role="group" aria-label="Media type">
        <button
          v-for="type in mediaTypes"
          :key="type.label"
          type="button"
          :aria-pressed="filters.kind === type.kind"
          @click="emit('change', { ...filters, kind: type.kind })"
        >
          {{ type.label }}
        </button>
      </div>

      <button
        type="button"
        class="btn btn-sm favorite-pill"
        :aria-pressed="!!filters.favorite"
        title="Filter to favorites"
        @click="toggleFavorites"
      >
        <Heart :size="14" :fill="filters.favorite ? 'currentColor' : 'none'" aria-hidden="true" />
        <span>Favorites</span>
      </button>

      <span v-if="status?.running" class="index-progress" role="status">
        Indexing · {{ status.indexed.toLocaleString() }} / {{ status.total.toLocaleString() }}
      </span>

      <div class="gallery-toolbar-right">
        <div class="media-type-toggle gallery-mode-switch" role="group" aria-label="Gallery layout">
          <button
            v-for="mode in galleryModes"
            :key="mode.value"
            type="button"
            :aria-pressed="route.view === mode.value"
            :aria-label="`${mode.label} view`"
            :title="`${mode.label} view`"
            @click="navigate(route.folder, mode.value)"
          >
            <component :is="mode.icon" :size="14" aria-hidden="true" />
            <span>{{ mode.label }}</span>
          </button>
        </div>
        <slot />
      </div>
    </div>
    <div
      v-if="
        filters.bucket ||
        filters.identity ||
        filters.rules?.length ||
        filters.favorite ||
        filters.prompt ||
        selected.length ||
        filters.rating ||
        filters.collection ||
        filters.tag
      "
      class="applied-filters"
      aria-label="Applied filters"
    >
      <button
        v-for="value in filters.bucket"
        :key="value"
        class="filter-chip"
        @click="emit('change', { ...filters, bucket: filters.bucket?.filter((v) => v !== value) })"
      >
        {{ value }} <X :size="13" />
      </button>
      <button
        v-if="filters.identity"
        class="filter-chip"
        @click="emit('change', { ...filters, identity: undefined })"
      >
        Model version · {{ filters.identity.slice(0, 8) }} <X :size="13" />
      </button>
      <button
        class="filter-chip"
        v-for="(rule, index) in filters.rules"
        :key="index"
        @click="emit('change', { ...filters, rules: filters.rules?.filter((_, i) => i !== index) })"
      >
        {{ rule.field }} {{ rule.op }} {{ rule.value }} <X :size="13" />
      </button>
      <template v-for="key in ['rating', 'collection', 'tag'] as const" :key="key">
        <button
          class="filter-chip"
          v-for="value in filters[key]"
          :key="value"
          @click="emit('change', { ...filters, [key]: filters[key]?.filter((v) => v !== value) })"
        >
          {{ key }} · {{ key === "rating" ? value : (names[value] ?? "Unavailable") }}
          <X :size="13" /></button
      ></template>
      <button
        v-if="filters.favorite"
        class="filter-chip"
        @click="emit('change', { ...filters, favorite: false })"
      >
        Favorites <X :size="13" />
      </button>
      <button
        v-if="filters.prompt"
        class="filter-chip"
        type="button"
        aria-label="Remove prompt search"
        @click="
          prompt = '';
          searchPrompts();
        "
      >
        <span>{{ filters.prompt }}</span><X :size="13" aria-hidden="true" />
      </button>
      <button
        v-for="value in selected"
        :key="`${value.kind}:${value.name}`"
        class="filter-chip"
        type="button"
        :aria-label="`Remove ${value.name}`"
        :title="value.name"
        @click="removeValue(value.kind, value.name)"
      >
        <span>{{ value.name }}</span><X :size="13" aria-hidden="true" />
      </button>
      <button class="btn btn-ghost btn-xs" type="button" @click="clear">Clear all</button>
    </div>
  </div>

  <dialog
    ref="dialog"
    class="facet-dialog"
    aria-labelledby="facet-dialog-title"
    @close="open = false"
  >
    <div class="facet-content">
      <header>
        <h2 id="facet-dialog-title">Filter media</h2>
        <button
          class="btn btn-ghost btn-sm btn-square"
          type="button"
          aria-label="Close filters"
          @click="dialog?.close()"
        >
          <X :size="18" />
        </button>
      </header>
      <div class="facet-kinds" role="group" aria-label="Filter categories">
        <button
          v-for="value in facetKinds"
          :key="value"
          class="btn btn-ghost btn-xs"
          type="button"
          :aria-pressed="kind === value"
          @click="selectKind(value)"
        >
          <span>{{ labels[value] }}</span>
          <span class="facet-kind-count" :class="{ invisible: !draft[value]?.length }">
            {{ draft[value]?.length || 0 }}
          </span>
        </button>
      </div>
      <label class="sr-only" for="facet-search">Find {{ labels[kind].toLowerCase() }}</label>
      <input
        id="facet-search"
        v-model="contains"
        class="input input-sm"
        type="search"
        :placeholder="`Find ${labels[kind].toLowerCase()}`"
      />
      <div ref="optionList" class="facet-options" :aria-busy="loading">
        <div v-if="failed" class="facet-message">
          <p>The filter values couldn’t be loaded.</p>
          <button class="details-link" type="button" @click="retry++">Try again</button>
        </div>
        <p v-else-if="loading && !choices.length" class="facet-message" role="status">Loading…</p>
        <p v-else-if="!choices.length" class="facet-message">
          {{
            status?.running
              ? "More values will appear as indexing finishes."
              : "No matching values."
          }}
        </p>
        <label v-for="choice in choices" v-else :key="choice.name" class="facet-option">
          <input
            class="checkbox checkbox-primary checkbox-xs"
            type="checkbox"
            :checked="draft[kind]?.includes(choice.name)"
            :disabled="!draft[kind]?.includes(choice.name) && (draft[kind]?.length ?? 0) >= 20"
            @change="toggleValue(choice.name)"
          />
          <span>{{ choice.name }}</span>
          <span v-if="choice.count !== null" class="facet-count">{{
            choice.count.toLocaleString()
          }}</span>
        </label>
      </div>
      <footer>
        <button class="btn btn-ghost btn-sm" type="button" @click="draft = {}">
          Reset selections
        </button>
        <button class="btn btn-primary btn-sm" type="button" @click="apply">Apply filters</button>
      </footer>
    </div>
  </dialog>
</template>
