<script setup lang="ts">
import { ExternalLink } from "@lucide/vue";
import { computed } from "vue";
import type { GenerationModel } from "../../shared/library";

const props = defineProps<{ model: GenerationModel }>();
const label = computed(() => props.model.linkName || props.model.name);
const title = computed(() => {
  if (!props.model.url) return props.model.name;
  if (label.value === props.model.name) return `Open ${label.value} on Civitai`;
  return `${props.model.name} — open ${label.value} on Civitai`;
});
</script>

<template>
  <span class="model-label">
    <a
      v-if="model.url"
      class="model-name model-link"
      :href="model.url"
      target="_blank"
      rel="noreferrer noopener"
      :title="title"
    >
      <span class="model-name-text">{{ label }}</span>
      <ExternalLink class="model-link-icon" :size="11" aria-hidden="true" />
    </a>
    <span v-else class="model-name" :title="model.name">{{ model.name }}</span>
  </span>
</template>
