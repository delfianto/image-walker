<script setup lang="ts">
import { Check, Copy } from "@lucide/vue";
import { computed, ref, useId } from "vue";

const props = defineProps<{ prompts: string[]; label?: string }>();
const expanded = ref(false);
const status = ref("");
const promptId = useId();
const full = computed(() => props.prompts.join("\n\n"));
const excerpt = computed(() => {
  const plain = full.value;
  const paragraph = plain.split("\n").slice(0, 4).join("\n");
  const shortened = paragraph.length > 280;
  const clipped = paragraph.slice(0, 280);
  const breakAt = shortened ? clipped.search(/\s+\S*$/) : -1;
  const trimmed = (breakAt > 240 ? clipped.slice(0, breakAt) : clipped).trimEnd();
  return trimmed.length < plain.length ? trimmed + "…" : plain;
});

async function copy() {
  try {
    await navigator.clipboard.writeText(full.value);
    status.value = "Copied";
  } catch {
    status.value = "Couldn’t copy. You can select the text to copy it.";
  }
}
</script>

<template>
  <div class="prompt-block">
    <div class="prompt-heading">
      <h4 v-if="label">{{ label }}</h4>
      <button class="btn btn-ghost btn-xs prompt-copy" type="button" @click="copy">
        <Check v-if="status === 'Copied'" aria-hidden="true" :size="14" />
        <Copy v-else aria-hidden="true" :size="14" />
        {{ status === "Copied" ? "Copied" : "Copy" }}
      </button>
    </div>
    <p :id="promptId" class="prompt-body">{{ expanded ? full : excerpt }}</p>
    <button
      v-if="excerpt !== full"
      class="details-link"
      type="button"
      :aria-expanded="expanded"
      :aria-controls="promptId"
      @click="expanded = !expanded"
    >
      {{ expanded ? "Show less" : "Show full prompt" }}
    </button>
    <p class="sr-only" role="status">{{ status }}</p>
    <p v-if="status && status !== 'Copied'" class="detail-subtle">{{ status }}</p>
  </div>
</template>
