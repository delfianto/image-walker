<script setup lang="ts">
import { ref, watch } from "vue";
import { galleryHref } from "../../shared/gallery-route";
import { mediaUrl, type ExplorerModel } from "../../shared/library";
import { useWorkspace } from "../workspace";
const { route, api, show, error, run } = useWorkspace();
const rows = ref<ExplorerModel[]>([]),
  search = ref(""),
  kind = ref(""),
  offset = ref(0),
  loading = ref(false);
const stats = ref<{ kind: string; name: string; amount: number }[]>([]);
const inventory = ref<{ status: string; reason: string; file?: string; triggers?: string[] }>();
function check(identity: string) {
  void run(async () => {
    inventory.value = await api("inventory", { identity });
  });
}
const active = ref("");
const href = galleryHref(route.value);
watch([kind, search], () => (offset.value = 0));
watch(
  [offset, search, kind],
  (_, __, cleanup) => {
    const task = new AbortController();
    loading.value = true;
    const timer = setTimeout(async () => {
      try {
        const list = await api<ExplorerModel[]>(
          "models",
          { href, offset: offset.value, kind: kind.value, search: search.value },
          task.signal,
        );
        if (!task.signal.aborted) rows.value = list;
      } catch (e) {
        if (!task.signal.aborted) error.value = (e as Error).message;
      } finally {
        if (!task.signal.aborted) loading.value = false;
      }
    }, 160);
    cleanup(() => {
      clearTimeout(timer);
      task.abort();
    });
  },
  { immediate: true },
);
function inspect(identity: string) {
  void run(async () => {
    stats.value = await api("models", { href, identity });
    inventory.value = undefined;
    active.value = identity;
  });
}
</script>
<template>
  <p>{{ route.folder || "Library" }} · Current filters · Counts reflect indexed media.</p>
  <div class="tool-row">
    <input
      type="search"
      v-model="search"
      placeholder="Model or version"
      aria-label="Model or version"
    /><select v-model="kind" aria-label="Model kind">
      <option value="">All models</option>
      <option v-for="v in ['Checkpoint', 'Diffusion model', 'LoRA', 'Model']" :key="v">
        {{ v }}
      </option>
    </select>
  </div>
  <p v-if="loading">Loading models…</p>
  <p v-else-if="!rows.length">No indexed models here. Clear filters or reopen after indexing.</p>
  <article v-for="m in rows.slice(0, 24)" :key="m.identity" class="record">
    <div class="tool-row">
      <img :src="mediaUrl('thumbnail', m)" alt="" loading="lazy" />
      <strong>{{ m.name }} {{ m.version }}</strong> {{ m.model_kind }} ·
      {{ m.hash || (m.url ? "Linked version" : "Name match only") }}
      <button class="btn btn-sm" @click="inspect(m.identity)">Details</button>
      <button class="btn btn-sm" @click="show({ ...route.filters, identity: m.identity })">
        View {{ m.amount }} items
      </button>
    </div>
    <p>
      Latest file modification {{ new Date(m.modified).toLocaleDateString() }} ·
      {{ m.inferred }} album associations
    </p>
    <template v-if="active === m.identity">
      <div class="tool-row">
        <button class="btn btn-sm" @click="check(m.identity)">
          {{ inventory ? "Rescan inventory" : "Check local inventory" }}
        </button>
        <template v-if="inventory"
          ><strong>{{ inventory.status }}</strong> {{ inventory.file }} · {{ inventory.reason }}
          {{ inventory.triggers?.join(", ") }}</template
        >
      </div>
      <a v-if="m.url" class="link" :href="m.url" target="_blank" rel="noopener noreferrer"
        >Civitai</a
      >
      <p v-if="m.triggers !== '[]'">Trigger words · {{ JSON.parse(m.triggers).join(", ") }}</p>
      <p v-for="s in stats" :key="s.kind + s.name">
        {{ s.kind }} · {{ s.name }} · {{ s.amount }} of {{ m.amount }}
      </p>
    </template>
  </article>
  <div class="tool-row">
    <button class="btn btn-sm" v-if="offset" @click="offset -= 24">Previous</button
    ><button class="btn btn-sm" v-if="rows.length > 24" @click="offset += 24">Next</button>
  </div>
</template>
