<script setup lang="ts">
import { computed, ref, onMounted, onUnmounted, watch, shallowRef, triggerRef } from "vue";
import type { GalleryItem } from "../../shared/library";
import { displaySettings } from "../display";
import type { useSelection } from "../selection";
import { gridWindow, masonryLayout } from "../tile-window";
import MediaCard from "./MediaCard.vue";

const props = defineProps<{
  items: GalleryItem[];
  wall?: boolean;
  selection: ReturnType<typeof useSelection>;
}>();
const emit = defineEmits<{ open: [item: GalleryItem] }>();
const { selected, toggle } = props.selection;
const { masonry, size } = displaySettings();
const staggered = computed(() => props.wall && masonry.value);
const grid = ref<HTMLElement>();
const probe = ref<HTMLElement>();
const columns = ref(1),
  stride = ref(0);
const layout = shallowRef<ReturnType<typeof masonryLayout>>();
const height = ref(0);
const top = ref(0),
  bottom = ref(0);
const focused = ref<number>();
const visible = computed(() => {
  const length = props.items.length;
  const list = layout.value
    ? layout.value.visible(top.value, bottom.value).filter((i) => i < length)
    : stride.value
      ? gridWindow(length, columns.value, stride.value, top.value, bottom.value)
      : [];
  const index = focused.value;
  if (index !== undefined && index < props.items.length && !list.includes(index)) {
    list.push(index);
    list.sort((a, b) => a - b);
  }
  return list;
});
function position(index: number) {
  return (
    layout.value?.style(index) ?? {
      gridColumn: String(1 + (index % columns.value)),
      gridRow: "1",
      transform: `translateY(${Math.floor(index / columns.value) * stride.value}px)`,
    }
  );
}
function viewport() {
  if (!grid.value) return;
  const y = grid.value.getBoundingClientRect().top;
  top.value = -y - 700;
  bottom.value = innerHeight - y + 700;
}
let frame = 0;
function schedule() {
  if (!frame)
    frame = requestAnimationFrame(() => {
      frame = 0;
      viewport();
    });
}
let previousWidth = 0;
function measure(reset = false) {
  const el = grid.value;
  if (!el) return;
  if (staggered.value) {
    const width = el.getBoundingClientRect().width;
    if (!width) return;
    if (
      reset ||
      !layout.value ||
      width !== previousWidth ||
      layout.value.length > props.items.length
    ) {
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
      const base = matchMedia("(max-width:740px)").matches ? 7.2 : 9.5;
      layout.value = masonryLayout(width, (rem * base * size.value) / 100);
      previousWidth = width;
    }
    const current = layout.value;
    if (current.length < props.items.length) {
      while (current.length < props.items.length) current.append(props.items[current.length]);
      triggerRef(layout);
    }
    height.value = current.height;
  } else if (probe.value) {
    layout.value = undefined;
    const css = getComputedStyle(el);
    columns.value = css.gridTemplateColumns.split(" ").length;
    const gap = parseFloat(css.rowGap) || 0;
    stride.value = probe.value.getBoundingClientRect().height + gap;
    height.value = Math.max(0, Math.ceil(props.items.length / columns.value) * stride.value - gap);
  }
  viewport();
}
let observer: ResizeObserver;
let proximity: IntersectionObserver;
function resize() {
  measure(true);
}
onMounted(() => {
  observer = new ResizeObserver(() => measure());
  observer.observe(grid.value!);
  if (probe.value) observer.observe(probe.value);
  proximity = new IntersectionObserver(
    ([entry]) => {
      if (entry.isIntersecting) window.addEventListener("scroll", schedule, { passive: true });
      else window.removeEventListener("scroll", schedule);
      viewport();
    },
    { rootMargin: "800px" },
  );
  proximity.observe(grid.value!);
  window.addEventListener("resize", resize);
  measure();
});
watch(
  [staggered, size, () => props.items, () => props.items.length],
  ([, density, items], [, oldDensity, old]) => {
    if (probe.value) observer.observe(probe.value);
    measure(items !== old || density !== oldDensity);
  },
  { flush: "post" },
);

onUnmounted(() => {
  observer?.disconnect();
  proximity?.disconnect();
  cancelAnimationFrame(frame);
  window.removeEventListener("scroll", schedule);
  window.removeEventListener("resize", resize);
});
</script>

<template>
  <div
    ref="grid"
    :class="[wall ? 'media-wall' : 'media-grid', { masonry: staggered }]"
    :style="{ height: height ? height + 'px' : undefined, alignContent: 'start' }"
    :role="wall ? 'region' : undefined"
    :aria-label="wall ? 'Media wall' : undefined"
  >
    <!-- Measure the real CSS card geometry without requesting a thumbnail. -->
    <div v-if="!staggered" ref="probe" aria-hidden="true" class="tile-probe">
      <span class="media-cover"></span>
      <span v-if="!wall" class="media-name">M</span>
    </div>
    <MediaCard
      v-for="index in visible"
      :style="position(index)"
      :key="items[index].path"
      :item="items[index]"
      :selected="selected.has(items[index].path)"
      :selecting="selected.size > 0"
      @focusin="focused = index"
      @focusout="focused = undefined"
      @toggle="toggle(items[index], $event)"
      :bare="wall"
      @open="emit('open', items[index])"
    />
  </div>
</template>
