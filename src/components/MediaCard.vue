<script setup lang="ts">
import { FileImage, Play } from "@lucide/vue";
import { ref, watch } from "vue";
import { mediaUrl, type MediaItem } from "../../shared/library";

const props = defineProps<{ item: MediaItem; bare?: boolean }>();
defineEmits<{ open: [] }>();
const failed = ref(false);
watch(
  () => mediaUrl("thumbnail", props.item),
  () => {
    failed.value = false;
  },
);
</script>

<template>
  <button class="media-card" type="button" :aria-label="`Open ${item.name}`" @click="$emit('open')">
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
    </span>
    <span v-if="!bare" class="media-name" :title="item.name">{{ item.name }}</span>
  </button>
</template>
