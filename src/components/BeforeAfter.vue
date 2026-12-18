<script setup lang="ts">
import { ref } from "vue";
import type { GalleryItem } from "../../shared/library";
import { mediaUrl } from "../../shared/library";
defineProps<{ pair: GalleryItem[] }>();
const split = ref(50),
  failed = ref(false);
function drag(e: PointerEvent) {
  const stage = e.currentTarget as HTMLElement;
  if (!stage.hasPointerCapture(e.pointerId)) return;
  const rect = stage.getBoundingClientRect();
  split.value = Math.min(
    100,
    Math.max(0, Math.round((100 * (e.clientX - rect.left)) / rect.width)),
  );
}
</script>
<template>
  <div
    class="wipe"
    @pointerdown="
      ($event.currentTarget as HTMLElement).setPointerCapture($event.pointerId);
      drag($event);
    "
    @pointermove="drag"
  >
    <img
      v-for="(item, index) in pair"
      :key="item.path"
      :src="mediaUrl('original', item)"
      :alt="item.name"
      @error="failed = true"
      :style="{ clipPath: index ? 'inset(0 0 0 ' + split + '%)' : undefined }"
    />
    <span :style="{ left: split + '%' }"></span>
  </div>
  <p v-if="failed" role="alert">Image unavailable. Switch to grid to retry.</p>
  <div class="wipe-tools">
    <span>{{ pair[0].name }}</span>
    <input
      type="range"
      min="0"
      max="100"
      aria-label="Before and after split"
      v-model.number="split"
    />
    <span>{{ pair[1].name }}</span
    ><button class="btn btn-sm" @click="split = 50">Reset split</button>
  </div>
</template>
<style scoped>
.wipe {
  position: relative;
  height: 50dvh;
  touch-action: none;
  cursor: ew-resize;
  overflow: hidden;
}
.wipe img {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  background: var(--canvas);
  object-fit: contain;
  pointer-events: none;
}
.wipe span {
  position: absolute;
  inset-block: 0;
  width: 2px;
  background: var(--surface);
  box-shadow: 0 0 4px var(--color-base-content);
}
.wipe-tools {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  flex-wrap: wrap;
  margin-block: 0.65rem;
}
.wipe-tools input {
  flex: 1;
}
.wipe-tools span {
  max-width: 22%;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
</style>
