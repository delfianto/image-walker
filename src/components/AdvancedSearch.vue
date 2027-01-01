<script setup lang="ts">
import { libraryFetch } from "../../shared/roots";

import { onMounted, ref, watch } from "vue";
import { fields, advanced, expression } from "../../shared/search";
import { facetKinds, writeMediaFilters, type FacetOption } from "../../shared/library";
import { galleryHref, readGalleryLocation } from "../../shared/gallery-route";
import { useWorkspace } from "../workspace";
import { preference } from "../preferences";
const { route, api, run, show, id, error } = useWorkspace();
type Search = { name: string; id: string; smart: number; href: string; version: number };
const searches = ref<Search[]>([]);
const source = ref(expression(route.value.filters));
const field = ref<(typeof fields)[number]>("model");
const value = ref("");
const suggestions = ref<string[]>([]);
const remember = preference<boolean>("searchHistory." + id.value, false);
const historyKey = "slidebox.queries." + id.value;
const recent = ref<string[]>([]);
function store(values: string[]) {
  recent.value = values;
  try {
    localStorage.setItem(historyKey, JSON.stringify(values));
  } catch {
    /* local storage disabled */
  }
}
async function load() {
  searches.value = await api<Search[]>("searches");
}
onMounted(() => {
  try {
    const list = JSON.parse(localStorage.getItem(historyKey) ?? "[]");
    if (Array.isArray(list)) recent.value = list.filter((x) => typeof x === "string").slice(0, 20);
  } catch {
    /* discard malformed history */
  }
  void run(load);
});
watch(
  [field, value],
  ([key, input], _, cleanup) => {
    suggestions.value = [];
    if (key === "orientation") suggestions.value = ["portrait", "landscape", "square"];
    if (!facetKinds.some((k) => k === key)) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      const params = new URLSearchParams({ path: route.value.folder, kind: key, contains: input });
      writeMediaFilters(params, route.value.filters);
      try {
        const rows: FacetOption[] = await (
          await libraryFetch("/api/facets?" + params, { signal: controller.signal })
        ).json();
        if (!controller.signal.aborted) suggestions.value = rows.map((r) => r.name);
      } catch {
        /* suggestions are optional */
      }
    }, 180);
    cleanup(() => {
      clearTimeout(timer);
      controller.abort();
    });
  },
  { immediate: true },
);
function add() {
  source.value = (source.value + " " + field.value + ":" + JSON.stringify(value.value)).trim();
  value.value = "";
}
function submit() {
  try {
    const filters = advanced(source.value, route.value.filters);
    if (remember.value && source.value)
      store([source.value, ...recent.value.filter((v) => v !== source.value)].slice(0, 20));
    show(filters);
  } catch (e) {
    error.value = (e as Error).message;
  }
}
function save(smart: boolean, search?: Search, rename = false) {
  const name = prompt("Search name", search?.name ?? "");
  if (!name) return;
  void run(async () => {
    const href = rename
      ? search!.href
      : galleryHref({ ...route.value, filters: advanced(source.value, route.value.filters) });
    await api("saveSearch", { name, smart, href, key: search?.id });
    await load();
  });
}
function open(search: Search) {
  if (search.version !== 1) {
    error.value = "Unsupported rule version. Save a new search.";
    return;
  }
  const loc = readGalleryLocation(new URL(search.href, location.origin));
  show(loc.filters, loc.folder, loc.view);
}
</script>
<template>
  <p>
    Search {{ route.folder || "the library" }} and its subfolders. Use quotes for spaces. Dates use
    midnight UTC, inclusive for after and exclusive for before.
  </p>
  <form class="tool-row" @submit.prevent="submit">
    <input
      aria-label="Search expression"
      v-model="source"
      maxlength="2048"
      placeholder='model:"Oak" steps:>25'
    /><button class="btn btn-primary btn-sm">Search</button>
  </form>
  <form class="tool-row" @submit.prevent="add">
    <select aria-label="Search field" v-model="field">
      <option v-for="key in fields" :key="key">{{ key }}</option>
    </select>
    <input
      aria-label="Search value"
      list="suggestions"
      required
      v-model="value"
      placeholder="Value or comparison"
    />
    <datalist id="suggestions"><option v-for="v in suggestions" :key="v">{{ v }}</option></datalist>
    <button class="btn btn-sm">Add condition</button>
  </form>
  <div class="tool-row">
    <button class="btn btn-sm" @click="save(false)">Save search</button
    ><button class="btn btn-sm" @click="save(true)">Save as smart collection</button>
  </div>
  <p>Saved searches are shared. Update uses the current expression and folder.</p>
  <div v-for="s in searches" :key="s.id" class="tool-row record">
    <button class="record-link" @click="open(s)">{{ s.name }}</button
    >{{ s.smart ? "Smart collection" : "Search" }}
    <button class="btn btn-ghost btn-xs" @click="save(!!s.smart, s, true)">Rename</button
    ><button class="btn btn-ghost btn-xs" @click="save(!!s.smart, s)">Update</button>
    <button
      class="btn btn-ghost btn-xs text-error"
      @click="
        run(async () => {
          await api('removeSearch', { key: s.id });
          await load();
        })
      "
    >
      Delete
    </button>
  </div>
  <label><input type="checkbox" v-model="remember" /> Remember searches in this browser</label>
  <div class="tool-row" v-if="recent.length">
    <button v-for="entry in recent" :key="entry" class="btn btn-xs" @click="source = entry">
      {{ entry }}</button
    ><button class="btn btn-xs" @click="store([])">Clear history</button>
  </div>
</template>
