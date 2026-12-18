<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from "vue";
import { mediaUrl, type GalleryItem, type MediaDetails } from "../../shared/library";
import { compareDetails, words } from "../compare";
import { fitView } from "../viewport";
import BeforeAfter from "./BeforeAfter.vue";
import ImageViewport from "./ImageViewport.vue";
import FavoriteButton from "./FavoriteButton.vue";
import FavoriteError from "./FavoriteError.vue";

const props = defineProps<{ items: GalleryItem[]; labels: Map<string, string> }>();
const emit = defineEmits<{ close: []; remove: [item: GalleryItem] }>();
const dialog = ref<HTMLDialogElement>();
const linked = ref(false),
  only = ref(true),
  active = ref(0);
const view = ref(fitView);
const data = ref<Record<string, MediaDetails | null>>(Object.create(null));
const narrow = ref(false);
const small = matchMedia("(max-width: 750px)");
function resize() {
  narrow.value = small.matches;
}
resize();
onMounted(() => {
  small.addEventListener("change", resize);
  dialog.value!.showModal();
});
onUnmounted(() => {
  small.removeEventListener("change", resize);
  dialog.value?.close();
});
const tasks = new Map<string, AbortController>();
async function details(item: GalleryItem) {
  tasks.get(item.path)?.abort();
  const task = new AbortController();
  tasks.set(item.path, task);
  delete data.value[item.path];
  try {
    const result = await fetch(mediaUrl("details", item), { signal: task.signal });
    if (!result.ok) throw new Error();
    const value = await result.json();
    if (!task.signal.aborted) data.value[item.path] = value;
  } catch {
    if (!task.signal.aborted) data.value[item.path] = null;
  }
}
const reference = ref(0),
  candidate = ref(1),
  slider = ref(false);
const pair = computed(() => [props.items[reference.value], props.items[candidate.value]]);
watch(
  () => pair.value.map((item) => item.path),
  (_, __, cleanup) => {
    data.value = Object.create(null);
    view.value = fitView;
    for (const item of pair.value) void details(item);
    cleanup(() => {
      for (const task of tasks.values()) task.abort();
      tasks.clear();
    });
  },
  { immediate: true },
);
const ordered = computed(() => [
  ...pair.value,
  ...props.items.filter((item) => !pair.value.includes(item)),
]);
function swap() {
  const previous = reference.value;
  reference.value = candidate.value;
  candidate.value = previous;
  active.value = reference.value;
}
function choose(index: number, first: boolean) {
  if (index === (first ? candidate : reference).value) swap();
  else (first ? reference : candidate).value = index;
  active.value = index;
}
function label(item: GalleryItem) {
  return props.labels.get(item.path);
}

const sections = computed(() => {
  const [a, b] = pair.value;
  const left = data.value[a.path],
    right = data.value[b.path];
  if (!left || !right) return [];
  const rows = compareDetails(left, right);
  rows.push({ section: "File", label: "Bytes", a: String(a.bytes), b: String(b.bytes) });
  const visible = rows.filter((row) => !only.value || row.a !== row.b);
  return [...new Set(visible.map((row) => row.section))].map((name) => ({
    name,
    rows: visible
      .filter((row) => row.section === name)
      .map((row) => ({
        ...row,
        parts: row.prompt && row.a !== row.b ? words(row.a ?? "", row.b ?? "") : null,
      })),
  }));
});
const sides = ["a", "b"] as const;
</script>
<template>
  <dialog ref="dialog" class="comparison" aria-label="Compare images" @close="emit('close')">
    <header>
      <strong>Compare</strong>
      <button class="btn btn-sm" @click="swap">Swap</button>
      <button class="btn btn-sm" :aria-pressed="slider" @click="slider = !slider">
        {{ slider ? "Show grid" : "Before / after" }}
      </button>
      <label v-if="!slider"><input type="checkbox" v-model="linked" /> Link zoom and pan</label>
      <button class="btn btn-sm" autofocus @click="dialog?.close()">Close comparison</button>
    </header>
    <FavoriteError />
    <div class="pair-select" v-if="items.length > 2">
      <label v-for="side in sides" :key="side"
        >{{ side === "a" ? "Reference" : "Candidate" }}
        <select
          :value="side === 'a' ? reference : candidate"
          @change="choose(Number(($event.target as HTMLSelectElement).value), side === 'a')"
        >
          <option v-for="(item, i) in items" :key="item.path" :value="i">
            {{ label(item) }} · {{ item.name }}
          </option>
        </select>
      </label>
    </div>
    <BeforeAfter v-if="slider" :pair="pair" />
    <div v-if="narrow && !slider" class="switch">
      <button
        v-for="(item, i) in items"
        :key="item.path"
        class="btn btn-sm"
        :aria-pressed="active === i"
        @click="active = i"
      >
        {{ label(item) }} · {{ item.name }}
      </button>
    </div>
    <div v-if="!slider" class="panes" :class="{ quad: items.length > 2 }">
      <template v-for="item in ordered" :key="item.path">
        <section v-if="!narrow || items[active] === item">
          <header>
            <strong :title="item.path">{{ label(item) }} · {{ item.name }}</strong>
            <FavoriteButton :item="item" />
            <button
              class="btn btn-xs"
              title="Remove and pin another image"
              @click="emit('remove', item)"
            >
              Replace
            </button>
          </header>
          <div class="canvas">
            <button
              v-if="!pair.includes(item)"
              class="thumbnail"
              :aria-label="'Compare with ' + item.name"
              @click="choose(items.indexOf(item), false)"
            >
              <img :src="mediaUrl('thumbnail', item)" :alt="item.name" /><span
                >Compare with {{ label(pair[0]) }}</span
              >
            </button>
            <ImageViewport
              v-else
              :item="item"
              :linked="linked ? view : undefined"
              @move="linked && (view = $event)"
            />
          </div>
        </section>
      </template>
    </div>
    <label><input type="checkbox" v-model="only" /> Only show differences</label>
    <template v-for="item in pair" :key="item.path">
      <p v-if="data[item.path] === null" role="alert">
        {{ item.name }} details unavailable.
        <button class="btn btn-sm" @click="details(item)">Retry</button>
      </p>
      <p v-else-if="!data[item.path]" role="status">Loading {{ item.name }} details…</p>
      <p v-else-if="!data[item.path]?.generation">
        {{ item.name }} has no recognized generation settings.
      </p>
      <p v-else-if="data[item.path]?.generation?.multipleOutputs">
        {{ item.name }} has multiple outputs. Settings may include other branches.
      </p>
    </template>
    <p v-if="!sections.length && pair.every((i) => data[i.path])">
      No differences in available fields. Workflow summaries do not compare full graphs.
    </p>
    <details
      v-for="section in sections"
      :key="section.name"
      :open="!['Negative prompt', 'Sampling', 'Extra', 'File'].includes(section.name)"
    >
      <summary>{{ section.name }} ({{ section.rows.length }})</summary>
      <div v-for="(row, index) in section.rows" :key="index" class="difference">
        <strong>{{ row.label }}</strong>
        <div v-for="side in sides" :key="side">
          <b>{{ label(pair[side === "a" ? 0 : 1]) }} · </b>
          <template v-if="row.parts && row[side]">
            <template v-for="(part, j) in row.parts" :key="j"
              ><template v-if="part.side === 'both'">{{ part.text }}</template
              ><del v-else-if="part.side === side && side === 'a'"
                ><span class="sr-only">Removed </span>{{ part.text }}</del
              ><ins v-else-if="part.side === side"
                ><span class="sr-only">Added </span>{{ part.text }}</ins
              ></template
            >
          </template>
          <template v-else>{{ row[side] ?? "Unavailable" }}</template>
        </div>
      </div>
    </details>
  </dialog>
</template>
<style scoped>
.pair-select {
  display: flex;
  gap: 0.6rem;
  margin-block: 0.5rem;
}
.pair-select label {
  min-width: 0;
  flex: 1;
}
.pair-select select {
  width: 100%;
  border: 1px solid var(--line);
  padding: 0.35rem;
  border-radius: 0.4rem;
  background: var(--surface);
}
.thumbnail {
  position: relative;
  width: 100%;
  height: 100%;
}
.thumbnail img {
  width: 100%;
  height: 100%;
  object-fit: contain;
}
.thumbnail span {
  position: absolute;
  inset: auto 0 0.3rem;
  margin: auto;
  width: fit-content;
  padding: 0.25rem 0.6rem;
  background: var(--surface);
  border-radius: 1rem;
}
@media (min-width: 751px) {
  .quad .canvas {
    height: clamp(11rem, 26dvh, 25rem);
  }
}
.comparison {
  margin: auto;
  width: min(96vw, 95rem);
  height: 95dvh;
  max-width: none;
  max-height: none;
  background: var(--surface);
  color: var(--color-base-content);
  padding: 1rem;
  border-radius: 1rem;
  overflow: auto;
  font-size: 0.85rem;
  overscroll-behavior: contain;
}
.comparison::backdrop {
  background: var(--scrim);
}
header,
.switch {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  flex-wrap: wrap;
  padding-block: 0.3rem;
}
header strong {
  margin-right: auto;
}
section header {
  flex-wrap: nowrap;
}
section strong,
.switch button {
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.switch button {
  max-width: 47%;
  display: block;
}
.switch [aria-pressed="true"] {
  background: var(--accent-surface);
}
.panes,
.difference {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 0.6rem;
  margin-block: 0.6rem;
}
section {
  min-width: 0;
}
.canvas {
  height: clamp(15rem, 48dvh, 38rem);
  background: var(--canvas);
  padding: 0.35rem;
}
details {
  border-top: 1px solid var(--line);
  margin-top: 0.6rem;
  padding-top: 0.6rem;
}
summary {
  cursor: pointer;
  font-weight: 600;
}
.difference {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.difference strong {
  grid-column: 1/-1;
  color: var(--ink-muted);
}
ins,
del {
  background: var(--accent-surface);
  font-weight: 650;
}
@media (max-width: 750px) {
  .panes {
    grid-template-columns: minmax(0, 1fr);
  }
  .comparison {
    padding: 0.5rem;
  }
}
</style>
