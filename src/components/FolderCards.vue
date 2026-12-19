<script setup lang="ts">
import { computed, ref } from "vue";
import { FolderClosed, ChevronRight } from "@lucide/vue";
import { type Folder, thumbnailUrl, thumbnailSize } from "../../shared/library";
import { useGridViewport } from "../grid-viewport";
import { gridWindow } from "../tile-window";
import { useNavigation } from "../navigation";
const props = defineProps<{ folders: Folder[] }>();
const { folderHref, followFolder } = useNavigation();
const { grid, probe, position, columns, stride, top, bottom, pixels, gap } = useGridViewport();
const height = computed(() =>
  Math.max(0, Math.ceil(props.folders.length / columns.value) * stride.value - gap.value),
);
const focus = ref<number>();
const visible = computed(() => {
  if (!stride.value) return [];
  const indices = gridWindow(
    props.folders.length,
    columns.value,
    stride.value,
    top.value,
    bottom.value,
  );
  if (
    focus.value !== undefined &&
    focus.value < props.folders.length &&
    !indices.includes(focus.value)
  ) {
    indices.push(focus.value);
    indices.sort((a, b) => a - b);
  }
  return indices.map((index) => ({ index, folder: props.folders[index] }));
});
</script>
<template>
  <section
    :ref="(el) => (grid = el as HTMLElement)"
    aria-label="Folders"
    class="folder-grid window-grid"
    :style="{ height: height + 'px' }"
  >
    <div :ref="(el) => (probe = el as HTMLElement)" class="tile-probe" aria-hidden="true">
      <span class="folder-cover"></span
      ><span class="folder-meta"
        ><span class="folder-label"
          ><span class="folder-name">M</span><span class="folder-count">1 item</span></span
        ></span
      >
    </div>
    <a
      v-for="{ index, folder } in visible"
      :style="position(index)"
      @focus="focus = index"
      @blur="focus = undefined"
      :key="folder.path"
      :href="folderHref(folder.path, 'folders')"
      class="folder-card"
      @click="followFolder($event, folder.path, 'folders')"
    >
      <span class="folder-cover">
        <FolderClosed :size="30" aria-hidden="true" />
        <img
          v-if="folder.cover"
          :src="thumbnailUrl(folder.cover, thumbnailSize(pixels))"
          alt=""
          loading="lazy"
          decoding="async"
          @error="($event.target as HTMLImageElement).hidden = true"
        />
      </span>
      <span class="folder-meta">
        <span class="folder-icon"><FolderClosed :size="15" aria-hidden="true" /></span>
        <span class="folder-label">
          <span class="folder-name" :title="folder.name">{{ folder.name }}</span>
          <span class="folder-count"
            >{{ folder.count.toLocaleString() }} {{ folder.count === 1 ? "item" : "items" }}</span
          >
        </span>
        <ChevronRight :size="15" aria-hidden="true" />
      </span>
    </a>
  </section>
</template>
