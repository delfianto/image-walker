<script setup lang="ts">
import SimilarImages from "./SimilarImages.vue";
import { ref, watch } from "vue";
import { X } from "@lucide/vue";
import { useWorkspace } from "../workspace";
import AdvancedSearch from "./AdvancedSearch.vue";
import ModelExplorer from "./ModelExplorer.vue";
import PromptLibrary from "./PromptLibrary.vue";
import ReviewHistory from "./ReviewHistory.vue";
import DuplicateReview from "./DuplicateReview.vue";
import Analytics from "./Analytics.vue";
import Organizer from "./Organizer.vue";
const { panel, error, busy } = useWorkspace();
const dialog = ref<HTMLDialogElement>();
watch(
  panel,
  (name) => {
    if (name && !dialog.value?.open) dialog.value?.showModal();
    if (!name) dialog.value?.close();
  },
  { flush: "post" },
);
</script>
<template>
  <dialog ref="dialog" class="workspace" :aria-label="panel" @close="panel = ''">
    <header>
      <h2>{{ panel }}</h2>
      <button class="btn btn-ghost btn-sm btn-square" aria-label="Close panel" @click="panel = ''">
        <X :size="18" />
      </button>
    </header>
    <p v-if="error" role="alert">{{ error }}</p>
    <fieldset :disabled="busy" :aria-busy="busy">
      <AdvancedSearch v-if="panel === 'Advanced search'" />
      <ModelExplorer v-if="panel === 'Models'" />
      <PromptLibrary v-if="panel === 'Prompts'" />
      <ReviewHistory v-if="panel === 'Recently viewed'" />
      <DuplicateReview v-if="panel === 'Duplicates'" />
      <SimilarImages v-if="panel === 'Find similar'" />
      <Analytics v-if="panel === 'Analytics'" />
      <Organizer v-if="panel === 'Organize'" />
    </fieldset>
  </dialog>
</template>
