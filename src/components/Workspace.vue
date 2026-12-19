<script setup lang="ts">
import SimilarImages from "./SimilarImages.vue";
import { ref, watch } from "vue";
import { X } from "@lucide/vue";
import { useWorkspace } from "../workspace";
import AdvancedSearch from "./AdvancedSearch.vue";
import Organizer from "./Organizer.vue";
import { lazyView } from "../lazy-view";

const PromptLibrary = lazyView(() => import("./PromptLibrary.vue"));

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
      <PromptLibrary v-if="panel === 'Prompts'" modal />
      <SimilarImages v-if="panel === 'Find similar'" />
      <Organizer v-if="panel === 'Organize'" />
    </fieldset>
  </dialog>
</template>
