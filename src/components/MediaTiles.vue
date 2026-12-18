<script setup lang="ts">
import type { GalleryItem } from "../../shared/library";
import { displaySettings } from "../display";
import type { useSelection } from "../selection";
import MediaCard from "./MediaCard.vue";

const props = defineProps<{
  items: GalleryItem[];
  wall?: boolean;
  selection: ReturnType<typeof useSelection>;
}>();
const emit = defineEmits<{ open: [item: GalleryItem] }>();
const { selected, toggle } = props.selection;
const { layout } = displaySettings();
</script>

<template>
  <MediaCard
    v-for="(item, index) in items"
    :style="layout?.cells[index]"
    :key="item.path"
    :item="item"
    :selected="selected.has(item.path)"
    :selecting="selected.size > 0"
    @toggle="toggle(item, $event)"
    :bare="wall"
    @open="emit('open', item)"
  />
</template>
