<script setup lang="ts">
import { Columns2, Copy, EyeOff, Pause, Play, Sparkles } from "@lucide/vue";
import { computed, onUnmounted, ref, watch } from "vue";
import { galleryHref } from "../../shared/gallery-route";
import { mediaUrl, type GalleryItem } from "../../shared/library";
import type { Library } from "../library";
import { useWorkspace } from "../workspace";

type MatchGroup = {
  type: string;
  count: number;
  items: GalleryItem[];
  pair: string;
};
type Result = {
  matches: MatchGroup[];
  progress: { running: boolean; done: number; failed: number; total: number; paused: boolean };
  total: number;
  indexed: number;
};

const props = defineProps<{ library: Library }>();
const { api, route, compare, source } = useWorkspace();

const result = ref<Result>();
const offset = ref(0);
const typeFilter = ref<"" | "Exact copy" | "Possible match">("");
const busyAction = ref(false);
const loadError = ref("");

let timer: number | undefined;
let closed = false;
let sequence = 0;

const formatBytes = (bytes: number) => {
  if (bytes <= 0) return "0 B";
  const units = ["B", "KiB", "MiB", "GiB"];
  const idx = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), 3);
  const val = bytes / 1024 ** idx;
  return `${new Intl.NumberFormat(undefined, { maximumFractionDigits: idx > 0 ? 1 : 0 }).format(val)} ${units[idx]}`;
};

async function update(command = "", pair = "") {
  if (!props.library.libraryId.value) return;
  const current = ++sequence;
  window.clearTimeout(timer);
  if (command && command !== "status") busyAction.value = true;
  loadError.value = "";
  try {
    const data = await api<Result>("duplicates", {
      command,
      type: typeFilter.value,
      pair,
      offset: offset.value,
      href: galleryHref(route.value),
    });
    if (closed || sequence !== current) return;
    if (command === "status" && result.value) {
      result.value.progress = data.progress;
      if (!data.progress.running) return update();
    } else {
      if (offset.value && offset.value >= data.total) {
        offset.value = Math.max(0, Math.floor((data.total - 1) / 24) * 24);
        return update();
      }
      result.value = data;
    }
    if (data.progress.running) {
      timer = window.setTimeout(() => void update("status"), 600);
    }
  } catch (err) {
    if (!closed && sequence === current)
      loadError.value = err instanceof Error ? err.message : "Scan failed.";
  } finally {
    if (sequence === current) busyAction.value = false;
  }
}

watch(
  [() => galleryHref(route.value), () => props.library.libraryId.value, typeFilter],
  ([, id]) => {
    if (id) {
      offset.value = 0;
      void update();
    }
  },
  { immediate: true },
);

onUnmounted(() => {
  closed = true;
  window.clearTimeout(timer);
});

const progressPercent = computed(() => {
  const p = result.value?.progress;
  if (!p || !p.total) return 0;
  return Math.min(100, Math.round((p.done / p.total) * 100));
});
</script>

<template>
  <section class="duplicates-page" aria-label="Duplicate review">
    <div class="model-toolbar">
      <button
        type="button"
        class="btn btn-sm"
        :class="{ 'btn-primary': !result?.progress.running }"
        :disabled="busyAction || !result"
        @click="update(result?.progress.running ? 'pause' : 'start')"
      >
        <Pause v-if="result?.progress.running" :size="14" aria-hidden="true" />
        <Play v-else :size="14" aria-hidden="true" />
        <span>
          {{
            result?.progress.running
              ? "Pause scan"
              : result?.progress.paused
                ? "Resume scan"
                : "Scan for duplicates"
          }}
        </span>
      </button>

      <div v-if="result" class="dup-progress-pill" role="status">
        <progress
          v-if="result.progress.running || result.progress.paused"
          class="dup-progress-bar"
          :value="result.progress.done"
          :max="Math.max(1, result.progress.total)"
        ></progress>
        <span>
          {{ result.progress.done.toLocaleString() }} /
          {{ result.progress.total.toLocaleString() }} scanned
          <template v-if="result.progress.running"> ({{ progressPercent }}%)</template>
          <template v-if="result.progress.failed"> · {{ result.progress.failed }} failed </template>
          · {{ result.indexed.toLocaleString() }} indexed in scope
        </span>
      </div>

      <select
        v-if="result && (result.matches.length || typeFilter)"
        v-model="typeFilter"
        class="model-select"
        aria-label="Filter match type"
      >
        <option value="">All match types</option>
        <option value="Exact copy">Exact copies</option>
        <option value="Possible match">Possible visual matches</option>
      </select>

      <span v-if="result" class="model-match-count">
        {{ result.total.toLocaleString() }} {{ result.total === 1 ? "pair" : "pairs" }}
      </span>
    </div>

    <p v-if="loadError" class="notice" role="alert">{{ loadError }}</p>

    <div v-else-if="!result" class="notice" role="status">
      <span class="loading loading-spinner loading-sm" aria-hidden="true"></span>
      Checking duplicate index…
    </div>

    <div v-else-if="!result.matches.length" class="notice">
      <Copy :size="28" />
      <h2>
        {{
          result.total === 0
            ? result.indexed === 0
              ? "Run a scan to check for duplicates"
              : "No duplicate pairs found in this scope"
            : "No pairs match this filter"
        }}
      </h2>
      <p>
        Exact copies match file bytes via SHA-256. Possible matches compare a 64-bit visual
        difference hash. Dismissing a pair hides it without modifying files on disk.
      </p>
      <button v-if="typeFilter" type="button" class="btn btn-sm" @click="typeFilter = ''">
        Show all pairs
      </button>
      <button
        v-else-if="!result.progress.running && result.indexed === 0"
        type="button"
        class="btn btn-primary btn-sm"
        @click="update('start')"
      >
        Scan for duplicates
      </button>
    </div>

    <template v-else>
      <div class="dup-pair-grid">
        <article v-for="group in result.matches" :key="group.pair" class="dup-pair-card">
          <header class="dup-pair-header">
            <div class="dup-pair-badges">
              <span
                class="dup-type-badge"
                :class="group.type === 'Exact copy' ? 'is-exact' : 'is-visual'"
              >
                <Copy v-if="group.type === 'Exact copy'" :size="12" aria-hidden="true" />
                <Sparkles v-else :size="12" aria-hidden="true" />
                {{ group.type }}
              </span>
              <span class="dup-group-count">{{ group.count }} files</span>
            </div>

            <div class="dup-pair-actions">
              <button
                v-if="group.items.every((i) => i.kind === 'image')"
                type="button"
                class="btn btn-primary btn-xs"
                @click="compare(group.items)"
              >
                <Columns2 :size="13" aria-hidden="true" /> Compare
              </button>
              <button
                type="button"
                class="btn btn-xs"
                :disabled="busyAction"
                @click="update('dismiss', group.pair)"
              >
                <EyeOff :size="13" aria-hidden="true" /> Dismiss
              </button>
            </div>
          </header>

          <div class="dup-items-row">
            <button
              v-for="item in group.items"
              :key="item.path"
              type="button"
              class="dup-item"
              :aria-label="`Preview ${item.path}`"
              @click="source(item)"
            >
              <div class="dup-item-thumb">
                <img :src="mediaUrl('thumbnail', item)" alt="" loading="lazy" decoding="async" />
              </div>
              <div class="dup-item-meta">
                <strong class="dup-item-path" :title="item.path">{{ item.path }}</strong>
                <span>
                  {{
                    item.width && item.height ? `${item.width} × ${item.height} px` : "Size unknown"
                  }}
                  · {{ formatBytes(item.bytes) }}
                </span>
              </div>
            </button>
          </div>
        </article>
      </div>

      <div v-if="offset > 0 || offset + 24 < result.total" class="pagination">
        <div class="tool-row">
          <button
            v-if="offset > 0"
            type="button"
            class="btn btn-sm"
            @click="
              offset = Math.max(0, offset - 24);
              update();
            "
          >
            Previous
          </button>
          <button
            v-if="offset + 24 < result.total"
            type="button"
            class="btn btn-sm"
            @click="
              offset += 24;
              update();
            "
          >
            Next
          </button>
        </div>
      </div>
    </template>
  </section>
</template>
