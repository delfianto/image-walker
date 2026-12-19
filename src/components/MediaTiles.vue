<script setup lang="ts">
import { computed, ref, watch, shallowRef, triggerRef } from "vue";
import { FolderClosed, ChevronRight } from "@lucide/vue";
import type { GalleryItem } from "../../shared/library";
import type { Library } from "../library";
import { displaySettings } from "../display";
import { useNavigation } from "../navigation";
import type { useSelection } from "../selection";
import { gridWindow, groupLayout, masonryLayout } from "../tile-window";
import { useGridViewport } from "../grid-viewport";
import MediaCard from "./MediaCard.vue";

const props = defineProps<{ library: Library; selection: ReturnType<typeof useSelection> }>();
const emit = defineEmits<{ open: [item: GalleryItem] }>();
const { selected, toggle } = props.selection;
const { media, folders, filtered } = props.library;
const { masonry, size } = displaySettings();
const { route, folderHref, followFolder } = useNavigation();
const wall = computed(() => route.value.view === "wall");
const staggered = computed(() => wall.value && masonry.value);
const grouped = computed(() => !wall.value && (route.value.view === "walk" || filtered.value));
const heading = computed(() => !wall.value && (grouped.value || folders.value.length > 0));
const { grid, probe, top, bottom, columns, stride, gap, pixels, width, rem, measure, position } =
  useGridViewport();
const focused = ref<number>();
const focusedGroup = ref<number>();
const headingHeight = computed(() => (heading.value ? rem.value * 2.25 : 0));
const rows = shallowRef<ReturnType<typeof groupLayout>>();
const masonryGrid = shallowRef<ReturnType<typeof masonryLayout>>();
const height = ref(0);
const slotPixels = ref(0);
const length = computed(() => media.value.length);
watch(
  [length, columns, stride, gap, width, headingHeight, staggered, size, rem],
  ([count, ...metrics], [old, ...previous]) => {
    const meta = props.library.geometry;
    if (!count || !meta || !width.value) return;
    const reset =
      old === undefined || count <= old || metrics.some((value, i) => value !== previous[i]);
    if (staggered.value) {
      if (reset || !masonryGrid.value) {
        const base = matchMedia("(max-width:740px)").matches ? 7.2 : 9.5;
        masonryGrid.value = masonryLayout(width.value, (rem.value * base * size.value) / 100);
      }
      const layout = masonryGrid.value;
      while (layout.length < count) layout.append({ width: 1, height: meta.ratios[layout.length] });
      slotPixels.value = Math.ceil(layout.columnWidth * devicePixelRatio);
      height.value = layout.height;
      triggerRef(masonryGrid);
    } else if (stride.value) {
      masonryGrid.value = undefined;
      if (wall.value) height.value = Math.ceil(count / columns.value) * stride.value - gap.value;
      else {
        if (reset || !rows.value)
          rows.value = groupLayout(
            columns.value,
            stride.value,
            gap.value,
            headingHeight.value,
            2 * rem.value,
          );
        rows.value.update(meta.groups);
        height.value = rows.value.height;
        triggerRef(rows);
      }
    }
  },
  { immediate: true },
);
watch([size, staggered], () => measure(), { flush: "post" });
const sections = computed(() => {
  const result: { folder: string; index: number; y: number; indices: number[] }[] = [];
  const count = length.value;
  if (!count) return result;
  const focus = focused.value;
  if (wall.value) {
    const indices = staggered.value
      ? (masonryGrid.value?.visible(top.value, bottom.value) ?? [])
      : stride.value
        ? gridWindow(count, columns.value, stride.value, top.value, bottom.value)
        : [];
    if (focus !== undefined && focus < count && !indices.includes(focus)) indices.push(focus);
    result.push({ folder: "", index: 0, y: 0, indices: indices.sort((a, b) => a - b) });
  } else {
    const layout = rows.value,
      groups = props.library.geometry?.groups;
    if (!layout || !groups || !stride.value) return result;
    const ids = new Set<number>();
    for (let i = layout.at(top.value); i < groups.length && layout.offsets[i] < bottom.value; i++)
      ids.add(i);
    if (focusedGroup.value !== undefined) ids.add(focusedGroup.value);
    for (const index of [...ids].sort((a, b) => a - b)) {
      const group = groups[index];
      if (!group) continue;
      const y = layout.offsets[index];
      const origin = y + headingHeight.value;
      const indices = gridWindow(
        group.count,
        columns.value,
        stride.value,
        top.value - origin,
        bottom.value - origin,
      ).map((i) => group.start + i);
      if (
        focus !== undefined &&
        focus >= group.start &&
        focus < group.start + group.count &&
        !indices.includes(focus)
      ) {
        indices.push(focus);
        indices.sort((a, b) => a - b);
      }
      result.push({ folder: group.folder, index, y, indices });
    }
  }
  return result;
});
watch(sections, (list) => void props.library.show(list.flatMap((s) => s.indices)), {
  immediate: true,
});
function style(index: number, group: number) {
  if (staggered.value) return masonryGrid.value?.style(index);
  return position(index - (wall.value ? 0 : props.library.geometry!.groups[group].start));
}
</script>
<template>
  <div
    :ref="(el) => (grid = el as HTMLElement)"
    :class="[wall ? 'media-wall' : 'media-grid', { masonry: staggered, 'window-grid': true }]"
    :style="{ height: height + 'px' }"
    :role="wall ? 'region' : undefined"
    :aria-label="wall ? 'Media wall' : undefined"
  >
    <div
      v-if="!staggered"
      :ref="(el) => (probe = el as HTMLElement)"
      aria-hidden="true"
      class="tile-probe"
    >
      <span class="media-cover"></span><span v-if="!wall" class="media-name">M</span>
    </div>
    <section
      v-for="section in sections"
      :key="section.folder"
      :class="wall ? 'wall-layer' : 'media-section window-section'"
      :style="wall ? undefined : { top: section.y + 'px' }"
      :aria-label="!grouped && !wall ? 'Media' : undefined"
      @focusin="focusedGroup = section.index"
      @focusout="focusedGroup = undefined"
    >
      <h2 v-if="heading">
        <span
          v-if="!grouped || (route.view === 'folders' && section.folder === route.folder)"
          class="group-heading"
        >
          <FolderClosed :size="17" /> In this folder
        </span>
        <a
          v-else
          class="group-heading"
          :title="section.folder"
          :href="folderHref(section.folder, 'folders')"
          @click="followFolder($event, section.folder, 'folders')"
        >
          <FolderClosed :size="17" /><span>{{ section.folder || "Library" }}</span
          ><ChevronRight :size="15" />
        </a>
      </h2>
      <div :class="wall ? 'wall-layer' : 'media-grid'">
        <template v-for="index in section.indices" :key="media[index]?.path ?? index">
          <MediaCard
            v-if="media[index]"
            :style="style(index, section.index)"
            :item="media[index]!"
            :pixels="staggered ? slotPixels : pixels"
            :masonry="staggered"
            :selected="selected.has(media[index]!.path)"
            :selecting="selected.size > 0"
            @focusin="focused = index"
            @focusout="focused = undefined"
            @toggle="toggle(media[index]!, $event)"
            :bare="wall"
            @open="emit('open', media[index]!)"
          />
          <div
            v-else
            aria-hidden="true"
            class="tile tile-placeholder"
            :style="style(index, section.index)"
          ></div>
        </template>
      </div>
    </section>
  </div>
</template>
