<script setup lang="ts">
import { computed } from "vue";
import { mediaUrl } from "../../shared/library";
import { useFavorites } from "../favorites";
import { useWorkspace } from "../workspace";
import type { usePins } from "../pins";
import type { useSelection } from "../selection";

const props = defineProps<{
  selection: ReturnType<typeof useSelection>;
  comparison: ReturnType<typeof usePins>;
}>();
const { notice, selected, clear, selectLoaded } = props.selection;
const { pins, pinError, removePin, openComparison } = props.comparison;
const { open } = useWorkspace();
const { busy, save } = useFavorites();
const canCompare = computed(
  () =>
    selected.size >= 2 &&
    selected.size <= 4 &&
    [...selected.values()].every((item) => item.kind === "image"),
);
</script>

<template>
  <p role="status" :class="notice ? 'selection-notice' : 'sr-only'">{{ notice }}</p>
  <div v-if="selected.size || pins.length || pinError" class="action-bar">
    <p role="alert" v-if="pinError">
      {{ pinError }} <button class="btn btn-xs" @click="pinError = ''">Dismiss</button>
    </p>
    <template v-if="pins.length">
      <button
        v-for="item in pins"
        :key="item.path"
        class="pin btn btn-sm"
        :aria-label="'Unpin ' + item.name"
        @click="removePin(item)"
      >
        <img :src="mediaUrl('thumbnail', item)" alt="" /><span>{{ item.name }}</span> ×
      </button>
      <button v-if="pins.length >= 2" class="btn btn-primary btn-sm" @click="openComparison()">
        Open comparison
      </button>
      <span v-else>Pin another image to compare</span>
    </template>
    <template v-if="selected.size">
      <button class="btn btn-sm" @click="open('Organize', [...selected.values()])">
        Organize selection
      </button>
      <button
        class="btn btn-sm"
        :disabled="!canCompare"
        @click="openComparison([...selected.values()])"
      >
        Compare
      </button>
      <span v-if="!canCompare">Select 2–4 images to compare</span>
      <button class="btn btn-sm" :disabled="busy" @click="save([...selected.values()], true, true)">
        Add to favorites
      </button>
      <button
        class="btn btn-sm"
        :disabled="busy"
        @click="save([...selected.values()], false, true)"
      >
        Remove from favorites
      </button>
      <span aria-live="polite">{{ selected.size }} selected</span>
      <button class="btn btn-sm" @click="selectLoaded">Select loaded</button>
      <button class="btn btn-sm" @click="clear()">Clear selection</button></template
    >
  </div>
</template>
