<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { LibraryBig, X } from "@lucide/vue";
import { activeRoot, rooted, type RootChoice } from "../../shared/roots";
import { galleryHref } from "../../shared/gallery-route";
import { mediaUrl, type LibraryPage, type GalleryItem } from "../../shared/library";
const roots = ref<RootChoice[]>([]);
const current = computed(() => roots.value.find((r) => r.key === activeRoot));
const dialog = ref<HTMLDialogElement>();
const results = ref<{ root: RootChoice; item: GalleryItem }[]>([]);
const loading = ref(false),
  failed = ref<string[]>([]),
  searched = ref(false),
  query = ref("");
let task: AbortController | undefined;
onMounted(async () => {
  try {
    const r = await fetch("/api/roots");
    if (r.ok) roots.value = await r.json();
  } catch {
    /* Default library still works. */
  }
});
async function search() {
  task?.abort();
  const controller = new AbortController();
  task = controller;
  results.value = [];
  failed.value = [];
  loading.value = true;
  searched.value = true;
  const all: typeof results.value = [];
  const params = new URLSearchParams({ view: "wall", q: query.value });
  for (const root of roots.value) {
    if (controller.signal.aborted) return;
    try {
      const r = await fetch(rooted("/api/library?" + params, root.key), {
        signal: controller.signal,
      });
      if (!r.ok) throw new Error();
      const page: LibraryPage = await r.json();
      for (const item of page.items) all.push({ item, root });
    } catch {
      if (!controller.signal.aborted) failed.value.push(root.name);
    }
  }
  if (controller.signal.aborted) return;
  results.value = all
    .sort(
      (a, b) =>
        b.item.modified - a.item.modified ||
        a.root.key.localeCompare(b.root.key) ||
        a.item.path.localeCompare(b.item.path),
    )
    .slice(0, 60);
  loading.value = false;
}
</script>
<template>
  <button
    v-if="roots.length > 1 || activeRoot !== 'main'"
    class="theme-toggle root-choice"
    aria-label="Switch library"
    :title="current?.name ?? 'Choose library'"
    @click="dialog?.showModal()"
  >
    <LibraryBig :size="17" /><span>{{ current?.name ?? "Choose library" }}</span>
  </button>
  <dialog
    class="workspace"
    aria-label="Libraries"
    ref="dialog"
    @close="
      task?.abort();
      loading = false;
    "
  >
    <header>
      <h2>Libraries</h2>
      <button
        class="btn btn-ghost btn-square btn-sm"
        aria-label="Close libraries"
        @click="dialog?.close()"
      >
        <X :size="18" />
      </button>
    </header>
    <div class="tool-row">
      <a
        class="btn btn-sm"
        v-for="root in roots"
        :key="root.key"
        :href="rooted('/', root.key)"
        :aria-current="activeRoot === root.key ? 'page' : undefined"
        >{{ root.name }}</a
      >
    </div>
    <h3>All libraries</h3>
    <p>Preview the newest 60 matches. Choose an item to open its folder.</p>
    <form class="tool-row" @submit.prevent="search">
      <input
        type="search"
        aria-label="Search all libraries"
        v-model="query"
        placeholder="Prompt words (optional)"
        maxlength="240"
      /><button class="btn btn-sm btn-primary" :disabled="loading">Search all</button>
    </form>
    <p role="alert" v-if="failed.length">
      Unavailable · {{ failed.join(", ") }}. Search again to retry.
    </p>
    <p v-if="loading" role="status">Searching…</p>
    <p v-else-if="searched && !results.length">No matches. Try fewer words.</p>
    <div class="merged">
      <a
        v-for="{ item, root } in results"
        :key="root.key + ':' + item.path"
        :href="
          galleryHref({
            root: root.key,
            folder: item.folder,
            view: 'folders',
            filters: { prompt: '', facets: {} },
          })
        "
        ><img loading="lazy" :src="mediaUrl('thumbnail', item, root.key)" :alt="item.name" />{{
          root.name
        }}
        · {{ item.name }}</a
      >
    </div>
  </dialog>
</template>
<style scoped>
.root-choice {
  margin-top: 0.75rem;
  flex-shrink: 0;
}
.root-choice span {
  white-space: nowrap;
  text-overflow: ellipsis;
  overflow: hidden;
}
.merged {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(7rem, 1fr));
  gap: 0.6rem;
  margin-top: 0.8rem;
}
.merged img {
  aspect-ratio: 1;
  object-fit: cover;
  width: 100%;
  border-radius: 0.5rem;
}
form {
  margin-top: 0.6rem;
}
</style>
