<script setup lang="ts">
import { Heart } from "@lucide/vue";
import type { GalleryItem } from "../../shared/library";
import { useFavorites } from "../favorites";
defineProps<{ item: GalleryItem }>();
const { busy, save } = useFavorites();
</script>
<template>
  <button
    class="btn btn-ghost btn-square favorite"
    :disabled="busy"
    :aria-label="`Favorite ${item.name}`"
    title="Favorite (F). Favorites are shared across this library"
    :aria-pressed="item.favorite"
    @click="save([item], !item.favorite)"
  >
    <Heart :size="17" :fill="item.favorite ? 'currentColor' : 'none'" />
  </button>
</template>
