<script setup lang="ts">
import { ref, onMounted } from "vue";
import { useWorkspace } from "../workspace";
import { mediaUrl, type GalleryItem } from "../../shared/library";
const {
  review: { enabled, shortcuts, history, clearHistory },
  api,
  run,
  source,
} = useWorkspace();
const items = ref<GalleryItem[]>([]);
onMounted(() =>
  run(async () => {
    items.value = await api("resolve", { items: history() });
  }),
);
</script>
<template>
  <label><input type="checkbox" v-model="shortcuts" /> Enable single-key shortcuts</label>
  <p>
    Focus a gallery tile or open a preview. F toggles favorites, C pins an image, I toggles preview
    details and 1–5 rate media. Use / to search, Space to activate a tile and Escape to dismiss.
    Arrow keys switch images or pan when zoomed.
  </p>
  <label
    ><input type="checkbox" v-model="enabled" /> Remember the last 50 previews in this
    browser</label
  >
  <button
    class="btn btn-sm"
    @click="
      run(async () => {
        clearHistory();
        items = [];
      })
    "
  >
    Clear history
  </button>
  <p v-if="!items.length">No recent previews. Enable history and open an image or video.</p>
  <div v-for="item in items" :key="item.path" class="tool-row record">
    <img :src="mediaUrl('thumbnail', item)" alt="" loading="lazy" /><button
      class="record-link"
      @click="source(item)"
    >
      {{ item.path }}
    </button>
  </div>
</template>
