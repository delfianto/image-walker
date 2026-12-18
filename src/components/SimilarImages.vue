<script setup lang="ts">
import { onMounted, onUnmounted, ref } from "vue";
import { mediaUrl, type GalleryItem } from "../../shared/library";
import { galleryHref } from "../../shared/gallery-route";
import { useWorkspace } from "../workspace";
const { route, targets, run, source, api } = useWorkspace();
const result = ref<{
  running: boolean;
  configured: boolean;
  indexed: number;
  total: number;
  failed: number;
  message: string;
  matches: { item: GalleryItem; score: number }[];
}>();
let timer: number,
  closed = false;
async function load(command = "") {
  window.clearTimeout(timer);
  const item = targets.value[0];
  result.value = await api("similarity", {
    command,
    href: galleryHref(route.value),
    item: { path: item.path, revision: item.revision },
  });
  if (result.value?.running && !closed) timer = window.setTimeout(() => run(() => load()), 800);
}
onMounted(() => run(() => load()));
onUnmounted(() => {
  closed = true;
  window.clearTimeout(timer);
});
</script>
<template>
  <p>
    Results use the current folder and filters. Indexing processes the entire library locally.
    Closing returns to the preview.
  </p>
  <template v-if="result">
    <p v-if="!result.configured">
      Similarity is disabled. Configure a local SqueezeNet model on the server first.
    </p>
    <p role="status">
      {{ result.indexed }} of {{ result.total }} images indexed · {{ result.failed }} failed.
      {{ result.message }}
    </p>
    <div class="tool-row">
      <button
        v-if="result.configured"
        class="btn btn-sm"
        @click="run(() => load(result?.running ? 'pause' : 'start'))"
      >
        {{ result.running ? "Pause indexing" : "Index images" }}
      </button>
      <button v-if="result.indexed" class="btn btn-sm" @click="run(() => load('clear'))">
        Remove similarity index
      </button>
    </div>
    <p v-if="!result.running && !result.matches.length">
      No indexed matches. Finish indexing or widen the search.
    </p>
    <div class="record tool-row" v-for="{ item, score } in result.matches" :key="item.path">
      <img :src="mediaUrl('thumbnail', item)" alt="" /><button
        class="record-link"
        @click="source(item)"
      >
        {{ item.path }}
      </button>
      {{ score.toFixed(3) }}
    </div>
  </template>
</template>
