<script setup lang="ts">
import { FileImage, Play, Check, Eye, Circle } from "@lucide/vue";
import { computed, ref, watch } from "vue";
import { thumbnailUrl, thumbnailSize, type GalleryItem as MediaItem } from "../../shared/library";

import { displaySettings } from "../display";
import FavoriteButton from "./FavoriteButton.vue";
const { model, dimensions } = displaySettings();
const props = defineProps<{
  item: MediaItem;
  bare?: boolean;
  pixels?: number;
  masonry?: boolean;
  selected: boolean;
  selecting: boolean;
}>();
const emit = defineEmits<{ open: []; toggle: [event: MouseEvent] }>();
const failed = ref(false);
const source = computed(() => {
  const { item, pixels = 480, bare, masonry } = props;
  const ratio = item.width && item.height ? item.height / item.width : 1;
  // The server fits the long edge inside a square. A cropped portrait
  // needs enough pixels across its short edge to fill the card.
  const scale = masonry ? Math.max(1, ratio) : Math.max(1, ratio, (bare ? 1 : 0.75) / ratio);
  return thumbnailUrl(item, thumbnailSize(pixels * scale));
});
watch(source, () => {
  failed.value = false;
});
</script>

<template>
  <div :data-path="item.path" class="tile" :class="{ chosen: selected, selecting }">
    <button
      class="media-card"
      type="button"
      :aria-label="`${selecting ? 'Select' : 'Open'} ${item.name}`"
      :aria-pressed="selecting ? selected : undefined"
      @click="selecting ? emit('toggle', $event) : emit('open')"
    >
      <span class="media-cover">
        <img
          v-if="!failed"
          :src="source"
          alt=""
          loading="lazy"
          decoding="async"
          @error="failed = true"
        />
        <FileImage v-else-if="item.kind === 'image'" aria-hidden="true" :size="28" />
        <span
          v-if="item.kind === 'video'"
          class="video-tile-mark"
          :class="{ 'is-placeholder': failed }"
        >
          <Play aria-hidden="true" :size="failed ? 26 : 15" />
        </span>
        <span
          v-if="(model && item.model) || (dimensions && item.width && item.height)"
          class="tile-info"
        >
          <span v-if="model && item.model">{{ item.model }}</span>
          <span v-if="dimensions && item.width && item.height"
            >{{ item.width }} × {{ item.height }}</span
          >
        </span>
      </span>
      <span v-if="!bare" class="media-name" :title="item.name">{{ item.name }}</span>
    </button>
    <button
      class="tile-action"
      :aria-label="`${selecting ? 'Preview' : 'Select'} ${item.name}`"
      @click="selecting ? emit('open') : emit('toggle', $event)"
    >
      <Eye v-if="selecting" :size="17" /><Circle v-else :size="16" />
    </button>
    <FavoriteButton :item="item" />
    <span v-if="selected" class="tile-check"><Check :size="16" /></span>
  </div>
</template>
