<script setup lang="ts">
import { ChevronDown, FileImage, FolderClosed, History, Keyboard, Play, Trash2 } from "@lucide/vue";
import { ref, watch } from "vue";
import { mediaUrl, type GalleryItem } from "../../shared/library";
import { displaySettings } from "../display";
import type { Library } from "../library";
import { useNavigation } from "../navigation";
import { useWorkspace } from "../workspace";
import FavoriteButton from "./FavoriteButton.vue";

const props = defineProps<{ library: Library }>();
const {
  review: { enabled, shortcuts, history, clearHistory },
  api,
  source,
} = useWorkspace();
const { navigate } = useNavigation();
const { model, dimensions } = displaySettings();

const items = ref<GalleryItem[]>([]);
const loading = ref(false);
const failedThumbs = ref<Record<string, boolean>>({});

async function loadHistory() {
  if (!props.library.libraryId.value) return;
  const refs = history();
  if (!refs.length) {
    items.value = [];
    return;
  }
  loading.value = true;
  try {
    items.value = await api<GalleryItem[]>("resolve", { items: refs });
  } catch {
    items.value = [];
  } finally {
    loading.value = false;
  }
}

watch(
  [() => props.library.libraryId.value, enabled],
  ([id]) => {
    if (id) void loadHistory();
  },
  { immediate: true },
);

function wipeHistory() {
  clearHistory();
  items.value = [];
}
</script>

<template>
  <section class="history-page" aria-label="Recently viewed media">
    <div class="model-toolbar">
      <label class="history-toggle">
        <input v-model="enabled" type="checkbox" />
        <span>Remember last 50 previews in this browser</span>
      </label>

      <label class="history-toggle">
        <input v-model="shortcuts" type="checkbox" />
        <span>Enable single-key shortcuts</span>
      </label>

      <details class="shortcut-popover">
        <summary class="btn btn-sm btn-ghost">
          <Keyboard :size="15" aria-hidden="true" />
          <span>Shortcut keys</span>
          <ChevronDown :size="14" aria-hidden="true" />
        </summary>
        <div class="shortcut-card">
          <dl>
            <div>
              <dt><kbd>F</kbd></dt>
              <dd>Toggle favorite</dd>
            </div>
            <div>
              <dt><kbd>C</kbd></dt>
              <dd>Pin image for comparison</dd>
            </div>
            <div>
              <dt><kbd>I</kbd></dt>
              <dd>Toggle preview details</dd>
            </div>
            <div>
              <dt><kbd>1</kbd>–<kbd>5</kbd></dt>
              <dd>Rate active media</dd>
            </div>
            <div>
              <dt><kbd>/</kbd></dt>
              <dd>Focus prompt search</dd>
            </div>
            <div>
              <dt><kbd>Space</kbd></dt>
              <dd>Quick preview focused tile</dd>
            </div>
            <div>
              <dt><kbd>←</kbd> <kbd>→</kbd></dt>
              <dd>Step preview or pan zoom</dd>
            </div>
            <div>
              <dt><kbd>Esc</kbd></dt>
              <dd>Dismiss active layer</dd>
            </div>
          </dl>
        </div>
      </details>

      <div class="history-toolbar-end">
        <span class="model-match-count">
          {{ items.length }} {{ items.length === 1 ? "recent item" : "recent items" }}
        </span>
        <button type="button" class="btn btn-sm" :disabled="!items.length" @click="wipeHistory">
          <Trash2 :size="14" aria-hidden="true" />
          <span>Clear history</span>
        </button>
      </div>
    </div>

    <div v-if="loading && !items.length" class="notice" role="status">
      <span class="loading loading-spinner loading-sm" aria-hidden="true"></span>
      Loading recent previews…
    </div>

    <div v-else-if="!items.length" class="notice">
      <History :size="28" />
      <h2>{{ enabled ? "No recent previews yet" : "Preview history is turned off" }}</h2>
      <p v-if="enabled">
        Open any image or video in the gallery and it will appear here for quick access in this
        browser.
      </p>
      <p v-else>
        Turn on <strong>Remember last 50 previews in this browser</strong> above to keep a local
        trail of media you inspect.
      </p>
      <button v-if="!enabled" type="button" class="btn btn-primary btn-sm" @click="enabled = true">
        Enable preview history
      </button>
    </div>

    <div v-else class="media-grid">
      <div v-for="item in items" :key="item.path" class="tile history-tile">
        <button
          type="button"
          class="media-card"
          :aria-label="`Open ${item.name}`"
          @click="source(item)"
        >
          <span class="media-cover">
            <img
              v-if="!failedThumbs[item.path]"
              :src="mediaUrl('thumbnail', item)"
              alt=""
              loading="lazy"
              decoding="async"
              @error="failedThumbs = { ...failedThumbs, [item.path]: true }"
            />
            <FileImage v-else-if="item.kind === 'image'" aria-hidden="true" :size="28" />
            <span
              v-if="item.kind === 'video'"
              class="video-tile-mark"
              :class="{ 'is-placeholder': failedThumbs[item.path] }"
            >
              <Play aria-hidden="true" :size="failedThumbs[item.path] ? 26 : 15" />
            </span>
            <span
              v-if="(model && item.model) || (dimensions && item.width && item.height)"
              class="tile-info"
            >
              <span v-if="model && item.model">{{ item.model }}</span>
              <span v-if="dimensions && item.width && item.height">
                {{ item.width }} × {{ item.height }}
              </span>
            </span>
          </span>
          <span class="media-name" :title="item.name">{{ item.name }}</span>
        </button>

        <button
          v-if="item.folder"
          type="button"
          class="history-folder-link"
          :title="`Open folder ${item.folder}`"
          @click="navigate(item.folder, 'folders')"
        >
          <FolderClosed :size="12" aria-hidden="true" />
          <span>{{ item.folder }}</span>
        </button>

        <FavoriteButton :item="item" />
      </div>
    </div>
  </section>
</template>
