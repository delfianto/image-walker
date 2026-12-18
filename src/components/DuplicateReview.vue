<script setup lang="ts">
import { onMounted, onUnmounted, ref } from "vue";
import { galleryHref } from "../../shared/gallery-route";
import { mediaUrl, type GalleryItem } from "../../shared/library";
import { useWorkspace } from "../workspace";
type Result = {
  matches: { type: string; count: number; items: GalleryItem[]; pair: string }[];
  progress: { running: boolean; done: number; failed: number; total: number; paused: boolean };
  total: number;
  indexed: number;
};
const { api, route, run, compare, source } = useWorkspace();
const result = ref<Result>();
const offset = ref(0);
let timer: number | undefined,
  closed = false;
async function update(command = "", pair = "") {
  window.clearTimeout(timer);
  const data = await api<Result>("duplicates", {
    command,
    pair,
    offset: offset.value,
    href: galleryHref(route.value),
  });
  if (closed) return;
  if (command === "status" && result.value) {
    result.value.progress = data.progress;
    if (!data.progress.running) return update();
  } else result.value = data;
  if (data.progress.running) timer = window.setTimeout(() => run(() => update("status")), 600);
}
onMounted(() => run(() => update()));
onUnmounted(() => {
  closed = true;
  window.clearTimeout(timer);
});
</script>
<template>
  <p>
    Scan this library locally. Results follow the current folder and filters. Possible matches are
    visual estimates. Dismissing a pair leaves both files untouched.
  </p>
  <template v-if="result">
    <div class="tool-row">
      <button
        class="btn btn-sm"
        @click="run(() => update(result?.progress.running ? 'pause' : 'start'))"
      >
        {{
          result.progress.running
            ? "Pause scan"
            : result.progress.paused
              ? "Resume scan"
              : "Scan for duplicates"
        }}
      </button>
      <span role="status"
        >{{ result.progress.done }} / {{ result.progress.total }} processed ·
        {{ result.progress.failed }} failed</span
      >
    </div>
    <p>{{ result.indexed }} indexed here · {{ result.total }} pairs</p>
    <article class="record" v-for="group in result.matches" :key="group.pair">
      <strong>{{ group.type }} · {{ group.count }} files</strong>
      <div class="tool-row" v-for="item in group.items" :key="item.path">
        <img :src="mediaUrl('thumbnail', item)" alt="" loading="lazy" />
        <button class="record-link" @click="source(item)">{{ item.path }}</button>
        {{ item.width ? item.width + " × " + item.height : "Unknown size" }} ·
        {{ item.bytes.toLocaleString() }} bytes
      </div>
      <div class="tool-row">
        <button
          v-if="group.items.every((i) => i.kind === 'image')"
          class="btn btn-sm"
          @click="compare(group.items)"
        >
          Compare</button
        ><button class="btn btn-sm" @click="run(() => update('dismiss', group.pair))">
          Dismiss pair
        </button>
      </div>
    </article>
    <div class="tool-row">
      <button
        v-if="offset"
        class="btn btn-sm"
        @click="
          offset -= 24;
          run(() => update());
        "
      >
        Previous</button
      ><button
        v-if="offset + 24 < result.total"
        class="btn btn-sm"
        @click="
          offset += 24;
          run(() => update());
        "
      >
        Next
      </button>
    </div>
  </template>
</template>
