<script setup lang="ts">
import { Settings2 } from "@lucide/vue";
import { ref } from "vue";
import { displaySettings } from "../display";
defineProps<{ isWall: boolean }>();
const { size, masonry, dimensions, model, hearts, reset } = displaySettings();
const dialog = ref<HTMLDialogElement>();
</script>
<template>
  <button
    class="btn btn-sm btn-square btn-ghost"
    aria-label="Display settings"
    title="Display settings"
    @click="dialog?.showModal()"
  >
    <Settings2 :size="18" />
  </button>
  <dialog class="folder-info display-options" ref="dialog" aria-label="Display settings">
    <h2>Display settings</h2>
    <label
      >Thumbnail size · {{ size }}%
      <input type="range" min="75" max="200" step="5" v-model.number="size"
    /></label>
    <label v-if="isWall"><input type="checkbox" v-model="masonry" /> Masonry layout</label>
    <label><input type="checkbox" v-model="model" /> Model name</label>
    <label><input type="checkbox" v-model="dimensions" /> Dimensions</label>
    <label><input type="checkbox" v-model="hearts" /> Keep favorite hearts visible</label>
    <form method="dialog">
      <button class="btn btn-sm" type="button" @click="reset">Reset</button
      ><button class="btn btn-sm btn-primary">Done</button>
    </form>
  </dialog>
</template>
<style scoped>
.display-options label {
  display: flex;
  align-items: center;
  padding-block: 0.5rem;
  gap: 0.6rem;
  flex-wrap: wrap;
}
input[type="range"] {
  width: 100%;
}
.display-options form {
  display: flex;
  justify-content: space-between;
}
</style>
