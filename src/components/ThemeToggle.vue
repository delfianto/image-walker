<script setup lang="ts">
import { Moon, Sun } from "@lucide/vue";
import { computed, onMounted, onUnmounted, ref } from "vue";

const storageKey = "slidebox-theme";
const root = document.documentElement;
const system = window.matchMedia("(prefers-color-scheme: dark)");
const preference = ref(root.dataset.theme);
const systemDark = ref(system.matches);
const isDark = computed(() =>
  preference.value === undefined ? systemDark.value : preference.value === "slidebox-dark",
);
const label = computed(() => (isDark.value ? "Light mode" : "Dark mode"));

function applyTheme(theme: string | null) {
  if (theme === "slidebox-light" || theme === "slidebox-dark") {
    root.dataset.theme = theme;
    preference.value = theme;
  } else {
    delete root.dataset.theme;
    preference.value = undefined;
  }
}

function toggle() {
  const theme = isDark.value ? "slidebox-light" : "slidebox-dark";
  applyTheme(theme);
  try {
    localStorage.setItem(storageKey, theme);
  } catch {
    // The toggle still works when browser storage is unavailable.
  }
}

function systemChanged(event: MediaQueryListEvent) {
  systemDark.value = event.matches;
}

function storageChanged(event: StorageEvent) {
  if (event.key === storageKey || event.key === null) applyTheme(event.newValue);
}

onMounted(() => {
  system.addEventListener("change", systemChanged);
  window.addEventListener("storage", storageChanged);
});
onUnmounted(() => {
  system.removeEventListener("change", systemChanged);
  window.removeEventListener("storage", storageChanged);
});
</script>

<template>
  <button
    class="theme-toggle"
    type="button"
    :aria-label="`Switch to ${label.toLowerCase()}`"
    :title="`Switch to ${label.toLowerCase()}`"
    @click="toggle"
  >
    <Sun v-if="isDark" :size="17" aria-hidden="true" />
    <Moon v-else :size="17" aria-hidden="true" />
    <span>{{ label }}</span>
  </button>
</template>
