<script setup lang="ts">
import { Play } from "@lucide/vue";
import { onMounted, onUnmounted, ref, watch } from "vue";
import { mediaUrl, type GalleryItem } from "../../shared/library";

const props = defineProps<{ items: GalleryItem[]; current: string }>();
const emit = defineEmits<{ select: [item: GalleryItem] }>();
const strip = ref<HTMLElement>();
let resize: ResizeObserver;

function center() {
  const track = strip.value;
  const active = track?.querySelector<HTMLElement>('[aria-current="true"]');
  if (!track || !active) return;
  // Only scroll the filmstrip. scrollIntoView can move the mobile details pane.
  if (track.contains(document.activeElement)) active.focus({ preventScroll: true });
  track.scrollLeft = active.offsetLeft - (track.clientWidth - active.offsetWidth) / 2;
}

onMounted(() => {
  resize = new ResizeObserver(center);
  resize.observe(strip.value!);
  center();
});
onUnmounted(() => resize.disconnect());
watch(() => [props.current, props.items], center, { flush: "post" });

function scroll(event: WheelEvent) {
  const track = strip.value!;
  if (event.ctrlKey || event.shiftKey || event.deltaX || track.scrollWidth <= track.clientWidth)
    return;
  event.preventDefault();
  track.scrollLeft += event.deltaY * (event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 : 1);
}
</script>

<template>
  <nav ref="strip" class="preview-filmstrip" aria-label="Nearby media" @wheel="scroll">
    <button
      v-for="item in items"
      :key="item.path"
      type="button"
      :aria-label="`Preview ${item.name}`"
      :tabindex="item.path === current ? 0 : -1"
      :aria-current="item.path === current ? 'true' : undefined"
      :title="item.name"
      @click="emit('select', item)"
    >
      <img
        :src="mediaUrl('thumbnail', item)"
        alt=""
        loading="lazy"
        @error="($event.target as HTMLImageElement).hidden = true"
      />
      <span v-if="item.kind === 'video'" class="filmstrip-video">
        <Play :size="12" aria-hidden="true" />
      </span>
    </button>
  </nav>
</template>

<style scoped>
.preview-filmstrip {
  position: relative;
  display: flex;
  flex: none;
  justify-content: safe center;
  gap: 0.45rem;
  padding: 0.65rem 0.85rem max(0.7rem, env(safe-area-inset-bottom));
  border-top: 1px solid var(--line);
  overflow-x: auto;
  overscroll-behavior-x: contain;
  scrollbar-width: thin;
  scrollbar-color: var(--line-strong) transparent;
  background: var(--surface);
}
button {
  position: relative;
  flex: none;
  width: clamp(3.8rem, 6vw, 5.5rem);
  aspect-ratio: 6 / 5;
  border: 2px solid transparent;
  border-radius: var(--radius-field);
  overflow: hidden;
  background: var(--canvas);
}
button:hover {
  border-color: var(--ink-muted);
}
button[aria-current="true"] {
  border-color: var(--color-primary);
  box-shadow: 0 0 0 2px var(--accent-line);
}
img {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
}
</style>
