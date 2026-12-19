<script setup lang="ts">
import { ChartColumn, RefreshCw } from "@lucide/vue";
import { computed, ref, watch, onUnmounted } from "vue";
import { galleryHref } from "../../shared/gallery-route";
import type { Library } from "../library";
import { useWorkspace } from "../workspace";

type Summary = {
  coverage: { total: number; processed: number; recognized: number; failed: number };
  sections: { name: string; known: number; rows: { label: string; amount: number }[] }[];
};

const props = defineProps<{ library?: Library }>();
const { route, api, show } = useWorkspace();

const result = ref<Summary>();
const loading = ref(false);

const failure = ref("");
let request: AbortController | undefined;
onUnmounted(() => request?.abort());
async function load() {
  if (props.library && !props.library.libraryId.value) return;
  request?.abort();
  const task = new AbortController();
  request = task;
  failure.value = "";
  loading.value = true;
  try {
    const data = await api<Summary>("analytics", { href: galleryHref(route.value) }, task.signal);
    if (!task.signal.aborted) result.value = data;
  } catch {
    if (!task.signal.aborted)
      failure.value = "Counts could not load. Select Refresh counts to try again.";
  } finally {
    if (!task.signal.aborted) loading.value = false;
  }
}

watch(
  [() => galleryHref(route.value), () => props.library?.libraryId.value],
  ([, id]) => {
    result.value = undefined;
    if (!props.library || id) void load();
  },
  { immediate: true },
);

const percent = (part: number, total: number) =>
  total > 0 ? `${Math.round((part / total) * 100)}%` : "0%";

const scopeLabel = computed(() => route.value.folder || "Entire library");
</script>

<template>
  <section class="analytics-page" aria-label="Generation analytics">
    <div class="model-toolbar">
      <span class="analytics-scope-note">
        Scope: <strong>{{ scopeLabel }}</strong> · Distinct media counts (excludes album-only model
        inferences; timestamps reflect UTC file modification month).
      </span>
      <button type="button" class="btn btn-sm ml-auto" :disabled="loading" @click="load">
        <RefreshCw :size="14" :class="{ 'animate-spin': loading }" aria-hidden="true" />
        <span>{{ loading ? "Refreshing…" : "Refresh counts" }}</span>
      </button>
    </div>

    <div v-if="loading && !result" class="notice" role="status">
      <span class="loading loading-spinner loading-sm" aria-hidden="true"></span>
      Calculating generation analytics…
    </div>

    <p v-else-if="failure" class="notice" role="alert">{{ failure }}</p>
    <template v-else-if="result">
      <div v-if="!result.coverage.total" class="notice">
        <ChartColumn :size="28" />
        <h2>No matching media in this scope</h2>
        <p>Clear active filters or switch to a folder with indexed images or videos.</p>
      </div>

      <template v-else>
        <div class="analytics-kpi-grid">
          <div class="analytics-kpi-card">
            <span class="kpi-label">Total media</span>
            <strong class="kpi-value">{{ result.coverage.total.toLocaleString() }}</strong>
            <span class="kpi-sub">In active scope</span>
          </div>
          <div class="analytics-kpi-card">
            <span class="kpi-label">Indexed coverage</span>
            <strong class="kpi-value">{{ result.coverage.processed.toLocaleString() }}</strong>
            <span class="kpi-sub">
              {{ percent(result.coverage.processed, result.coverage.total) }} scanned
            </span>
          </div>
          <div class="analytics-kpi-card">
            <span class="kpi-label">Recognized metadata</span>
            <strong class="kpi-value">{{ result.coverage.recognized.toLocaleString() }}</strong>
            <span class="kpi-sub">
              {{ percent(result.coverage.recognized, result.coverage.total) }} with prompt / graph
            </span>
          </div>
          <div class="analytics-kpi-card" :class="{ 'is-warn': result.coverage.failed > 0 }">
            <span class="kpi-label">Unreadable metadata</span>
            <strong class="kpi-value">{{ result.coverage.failed.toLocaleString() }}</strong>
            <span class="kpi-sub">
              {{
                result.coverage.processed < result.coverage.total
                  ? "Indexing still running…"
                  : "Completed"
              }}
            </span>
          </div>
        </div>

        <div class="analytics-cards-grid">
          <section
            v-for="section in result.sections"
            :key="section.name"
            class="analytics-card"
            :aria-label="section.name"
          >
            <header class="analytics-card-header">
              <h2>{{ section.name }}</h2>
              <span>
                {{ (result.coverage.total - section.known).toLocaleString() }} unrecorded
              </span>
            </header>

            <p v-if="!section.rows.length" class="detail-subtle p-3">
              No recorded values in this category.
            </p>

            <ul v-else class="analytics-bars">
              <li v-for="row in section.rows" :key="row.label">
                <button
                  type="button"
                  class="analytics-bar-row"
                  :title="`Filter gallery by ${section.name} · ${row.label}`"
                  @click="
                    show({
                      ...route.filters,
                      bucket: [...(route.filters.bucket ?? []), `${section.name} · ${row.label}`],
                    })
                  "
                >
                  <div class="analytics-bar-top">
                    <span class="analytics-bar-label">{{ row.label }}</span>
                    <span class="analytics-bar-count">
                      {{ row.amount.toLocaleString() }}
                      <small>({{ percent(row.amount, result.coverage.total) }})</small>
                    </span>
                  </div>
                  <div class="analytics-bar-track" aria-hidden="true">
                    <div
                      class="analytics-bar-fill"
                      :style="{
                        width: `${Math.max(1.5, Math.min(100, (row.amount / result.coverage.total) * 100))}%`,
                      }"
                    ></div>
                  </div>
                </button>
              </li>
            </ul>
          </section>
        </div>
      </template>
    </template>
  </section>
</template>
