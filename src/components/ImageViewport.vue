<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from "vue";
import { Minus, Plus } from "@lucide/vue";
import { mediaUrl, type MediaItem } from "../../shared/library";
import { clamp, fitView, focal, zoomAt, type Viewport } from "../viewport";

const props = defineProps<{ item: MediaItem; linked?: Viewport }>();
const emit = defineEmits<{ move: [view: Viewport]; ready: []; failed: [] }>();
const local = ref(fitView);
const view = computed(() => props.linked ?? local.value);
const frame = ref<HTMLElement>();
const width = ref(1),
  height = ref(1),
  naturalWidth = ref(0),
  naturalHeight = ref(0);
const failed = ref(false);
const attempt = ref(0);
const fit = computed(() =>
  Math.min(width.value / (naturalWidth.value || 1), height.value / (naturalHeight.value || 1)),
);
const scale = computed(() => view.value.zoom * fit.value);
const renderedWidth = computed(() => naturalWidth.value * scale.value);
const renderedHeight = computed(() => naturalHeight.value * scale.value);
const x = computed(() => focal(view.value.x, width.value, renderedWidth.value));
const y = computed(() => focal(view.value.y, height.value, renderedHeight.value));
let observer: ResizeObserver;
onMounted(() => {
  observer = new ResizeObserver(([entry]) => {
    width.value = Math.max(entry.contentRect.width, 1);
    height.value = Math.max(entry.contentRect.height, 1);
  });
  observer.observe(frame.value!);
});
onUnmounted(() => observer.disconnect());
function load(event: Event) {
  const image = event.target as HTMLImageElement;
  naturalWidth.value = image.naturalWidth;
  naturalHeight.value = image.naturalHeight;
  emit("ready");
}
function move(next: Viewport) {
  local.value = next;
  emit("move", next);
}
function zoom(target: number, dx = 0, dy = 0) {
  if (!naturalWidth.value) return;
  const z = clamp(target, Math.min(1, 1 / fit.value), Math.max(16, 1 / fit.value));
  const w = naturalWidth.value * z * fit.value,
    h = naturalHeight.value * z * fit.value;
  move({
    zoom: z,
    x: focal(zoomAt(x.value, dx, renderedWidth.value, w), width.value, w),
    y: focal(zoomAt(y.value, dy, renderedHeight.value, h), height.value, h),
  });
}
function wheel(e: WheelEvent) {
  if (e.ctrlKey && !e.cancelable) return;
  const rect = frame.value!.getBoundingClientRect();
  zoom(
    view.value.zoom * (e.deltaY > 0 ? 1 / 1.2 : 1.2),
    e.clientX - rect.left - width.value / 2,
    e.clientY - rect.top - height.value / 2,
  );
}
const pointers = new Map<number, PointerEvent>();
function start(e: PointerEvent) {
  if (!naturalWidth.value || e.button !== 0) return;
  frame.value!.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, e);
}
function drag(e: PointerEvent) {
  const last = pointers.get(e.pointerId);
  if (!last) return;
  pointers.set(e.pointerId, e);
  const other = [...pointers.values()].find((p) => p.pointerId !== e.pointerId);
  if (other) {
    const distance = (p: PointerEvent) =>
      Math.hypot(p.clientX - other.clientX, p.clientY - other.clientY);
    const rect = frame.value!.getBoundingClientRect();
    zoom(
      (view.value.zoom * distance(e)) / Math.max(1, distance(last)),
      (e.clientX + other.clientX - width.value) / 2 - rect.left,
      (e.clientY + other.clientY - height.value) / 2 - rect.top,
    );
  } else pan(e.clientX - last.clientX, e.clientY - last.clientY);
}
function pan(dx: number, dy: number) {
  move({
    zoom: view.value.zoom,
    x: focal(x.value - dx / renderedWidth.value, width.value, renderedWidth.value),
    y: focal(y.value - dy / renderedHeight.value, height.value, renderedHeight.value),
  });
}
function keys(e: KeyboardEvent) {
  if (!naturalWidth.value || e.ctrlKey || e.metaKey || e.altKey) return;
  const actions: Record<string, () => void> = {
    "+": () => zoom(view.value.zoom * 1.25),
    "-": () => zoom(view.value.zoom / 1.25),
    "0": () => move(fitView),
    "1": () => zoom(1 / fit.value),
    ArrowLeft: () => pan(32, 0),
    ArrowRight: () => pan(-32, 0),
    ArrowUp: () => pan(0, 32),
    ArrowDown: () => pan(0, -32),
  };
  if (e.key.startsWith("Arrow") && view.value.zoom <= 1) return;
  if (Object.hasOwn(actions, e.key)) {
    e.preventDefault();
    actions[e.key]();
  }
}
</script>
<template>
  <div class="viewport" @keydown="keys">
    <div
      class="image-plane"
      ref="frame"
      tabindex="0"
      role="group"
      aria-label="Image. Plus or minus to zoom, arrows to pan, zero to fit."
      @wheel.prevent="wheel"
      @pointerdown="start"
      @pointermove="drag"
      @lostpointercapture="pointers.delete($event.pointerId)"
      @pointercancel="pointers.delete($event.pointerId)"
    >
      <p v-if="failed">
        Image unavailable.
        <button
          class="btn btn-sm"
          @click="
            failed = false;
            attempt++;
          "
        >
          Retry
        </button>
      </p>
      <template v-else>
        <span v-if="!naturalWidth" role="status">Loading image…</span>
        <img
          :key="attempt"
          draggable="false"
          :src="mediaUrl('original', item)"
          :alt="item.name"
          @load="load"
          @error="
            failed = true;
            emit('failed');
          "
          :style="{
            width: renderedWidth + 'px',
            height: renderedHeight + 'px',
            left: width / 2 - x * renderedWidth + 'px',
            top: height / 2 - y * renderedHeight + 'px',
          }"
        />
      </template>
    </div>
    <div v-if="naturalWidth" class="zoom-tools">
      <button class="btn btn-ghost btn-xs" @click="move(fitView)">Fit</button>
      <button class="btn btn-ghost btn-xs" aria-label="Zoom out" @click="zoom(view.zoom / 1.25)">
        <Minus :size="15" />
      </button>
      <button
        class="btn btn-ghost btn-xs"
        title="Actual size"
        aria-label="Actual size"
        @click="zoom(1 / fit)"
      >
        {{ Math.round(scale * 100) }}%
      </button>
      <button class="btn btn-ghost btn-xs" aria-label="Zoom in" @click="zoom(view.zoom * 1.25)">
        <Plus :size="15" />
      </button>
    </div>
  </div>
</template>
<style scoped>
.viewport {
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.3rem;
}
.image-plane {
  position: relative;
  width: 100%;
  flex: 1;
  overflow: hidden;
  display: grid;
  place-items: center;
  touch-action: none;
  outline-offset: -3px;
  cursor: grab;
}
.image-plane:active {
  cursor: grabbing;
}
.image-plane img {
  position: absolute;
  max-width: none;
  max-height: none;
  pointer-events: none;
  user-select: none;
}
.zoom-tools {
  display: flex;
  align-items: center;
  gap: 0.1rem;
  border-radius: 1rem;
  background: var(--surface);
}
.zoom-tools .btn {
  min-height: 1.85rem;
  padding-inline: 0.55rem;
}
</style>
