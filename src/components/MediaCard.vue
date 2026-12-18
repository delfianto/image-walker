<script setup lang="ts">
import { FileImage, Play, Check, Eye, Circle } from "@lucide/vue";
import { ref, watch } from "vue";
import { mediaUrl, type GalleryItem as MediaItem } from "../../shared/library";

import { displaySettings } from "../display";
import FavoriteButton from "./FavoriteButton.vue";
const { model, dimensions } = displaySettings();
const props = defineProps<{
  item: MediaItem;
  bare?: boolean;
  selected: boolean;
  selecting: boolean;
}>();
const emit = defineEmits<{ open: []; toggle: [event: MouseEvent] }>();
const failed = ref(false);
watch(
  () => mediaUrl("thumbnail", props.item),
  () => {
    failed.value = false;
  },
);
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
          :src="mediaUrl('thumbnail', item)"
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
