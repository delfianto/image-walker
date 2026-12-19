<script setup lang="ts">
import {
  Boxes,
  Check,
  ChevronDown,
  Copy,
  Cpu,
  ExternalLink,
  FileCode2,
  HardDrive,
  Images,
  Layers,
  RefreshCw,
  Search,
  Sparkles,
  TriangleAlert,
  X,
} from "@lucide/vue";
import { computed, nextTick, onMounted, onUnmounted, ref, shallowRef, watch } from "vue";
import { galleryHref } from "../../shared/gallery-route";
import {
  mediaUrl,
  modelPreviewUrl,
  normalizeModelStem,
  type CatalogModel,
  type ComfyStatus,
  type FacetKind,
  type ModelKind,
  type ModelsCatalogResponse,
  type SafetensorsInfo,
} from "../../shared/library";
import { displaySettings } from "../display";
import type { Library } from "../library";
import { useWorkspace } from "../workspace";

const props = defineProps<{ library: Library }>();
const { route, api, show, focusedModel } = useWorkspace();
const { size } = displaySettings();

type ScopeFilter = "all" | "installed" | "used" | "missing";
type SortOrder = "used" | "modified" | "recent" | "name" | "size";
type PreparedModel = CatalogModel & { readonly _haystack: string };

const nameCollator = new Intl.Collator(undefined, { sensitivity: "base", numeric: true });

const models = shallowRef<PreparedModel[]>([]);
const comfy = ref<ComfyStatus>({ configured: false, online: false, url: null });
const architectures = ref<string[]>([]);
const kinds = ref<ModelKind[]>([]);
const counts = ref({ all: 0, installed: 0, used: 0, missing: 0 });

const scopeFilter = ref<ScopeFilter>("all");
const search = ref("");
const selectedKind = ref("");
const selectedArch = ref("");
const sortOrder = ref<SortOrder>("used");

const loading = ref(false);
const rescanning = ref(false);
const loadError = ref("");

const isScoped = computed(() => Boolean(route.value.folder || props.library.filtered.value));
const scopedTabLabel = computed(() => {
  const folderName = route.value.folder.split("/").filter(Boolean).at(-1);
  return folderName ? `In ${folderName}` : "Matching filters";
});

watch(isScoped, (scoped) => {
  if (!scoped && scopeFilter.value === "used") {
    scopeFilter.value = "all";
  }
});

const failedStage = ref<Record<string, number>>({});

// Inspector drawer state
const drawer = ref<HTMLDialogElement | null>(null);
const activeModel = ref<CatalogModel | null>(null);
const pairings = ref<{ kind: string; name: string; amount: number }[]>([]);
const pairingsLoading = ref(false);
const safetensors = ref<SafetensorsInfo | null>(null);
const safetensorsLoading = ref(false);
const inventoryCheck = ref<{
  status: string;
  reason: string;
  file?: string;
  triggers?: string[];
} | null>(null);
const inventoryLoading = ref(false);
const copiedKey = ref("");
let copyTimer: ReturnType<typeof setTimeout> | undefined;

function flashCopy(key: string, value: string) {
  void navigator.clipboard
    .writeText(value)
    .then(() => {
      copiedKey.value = key;
      clearTimeout(copyTimer);
      copyTimer = setTimeout(() => {
        if (copiedKey.value === key) copiedKey.value = "";
      }, 1600);
    })
    .catch(() => {});
}

const formatBytes = (bytes?: number | null) => {
  if (!bytes || bytes <= 0) return "";
  const units = ["B", "KiB", "MiB", "GiB"];
  const idx = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), 3);
  const val = bytes / 1024 ** idx;
  return `${new Intl.NumberFormat(undefined, { maximumFractionDigits: idx > 1 ? 2 : 0 }).format(val)} ${units[idx]}`;
};

const formatGiB = (bytes: number) =>
  `${new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 }).format(bytes / 1024 ** 3)} GiB`;

const comfySummary = computed(() => {
  if (!comfy.value.configured) return "";
  if (!comfy.value.online) return "ComfyUI offline · showing local catalog";
  const ver = comfy.value.version ? `ComfyUI ${comfy.value.version}` : "ComfyUI online";
  const devs = comfy.value.devices ?? [];
  if (!devs.length) return ver;
  const primary = devs[0]!;
  const vram = primary.vramTotal
    ? ` (${formatGiB(primary.vramFree)} free / ${formatGiB(primary.vramTotal)})`
    : "";
  const extra = devs.length > 1 ? ` +${devs.length - 1} GPU` : "";
  return `${ver} · ${primary.name}${vram}${extra}`;
});

let catalogController: AbortController | undefined;

async function fetchCatalog(refresh = false) {
  if (!props.library.libraryId.value) return;
  catalogController?.abort();
  const controller = new AbortController();
  catalogController = controller;

  if (refresh) rescanning.value = true;
  else if (!models.value.length) loading.value = true;
  loadError.value = "";

  try {
    const href = galleryHref(route.value);
    const res = await api<ModelsCatalogResponse>(
      "modelCatalog",
      { href, refresh },
      controller.signal,
    );
    if (controller.signal.aborted) return;
    models.value = res.models.map((m) => ({
      ...m,
      _haystack: [
        m.displayName,
        m.name,
        m.filename ?? "",
        m.version ?? "",
        m.baseModel ?? "",
        m.hash ?? "",
        m.sha256 ?? "",
        ...m.triggers,
        ...m.tags,
      ]
        .join(" ")
        .toLowerCase(),
    }));
    comfy.value = res.comfy;
    architectures.value = res.architectures;
    kinds.value = res.kinds;
    counts.value = res.counts;

    if (activeModel.value) {
      const updated = res.models.find((m) => m.identity === activeModel.value?.identity);
      if (updated) activeModel.value = updated;
    }
    if (focusedModel.value) {
      resolveFocusedModel(focusedModel.value);
    }
  } catch (err) {
    if (!controller.signal.aborted) {
      loadError.value = err instanceof Error ? err.message : "Models could not be loaded.";
    }
  } finally {
    if (!controller.signal.aborted) {
      loading.value = false;
      rescanning.value = false;
      await nextTick();
      measureViewport();
    }
  }
}

function resolveFocusedModel(hint: string) {
  const lower = hint.toLowerCase();
  const baseHint = lower.split("/").at(-1);
  const found =
    models.value.find((m) => m.identity === hint) ??
    models.value.find((m) => m.hash && m.hash.toLowerCase() === lower) ??
    models.value.find((m) => m.url && m.url === hint) ??
    models.value.find((m) => normalizeModelStem(m.name) === lower) ??
    models.value.find((m) => baseHint && normalizeModelStem(m.name).split("/").at(-1) === baseHint);
  focusedModel.value = "";
  if (found) openInspector(found);
}

watch(
  [() => galleryHref(route.value), () => props.library.libraryId.value],
  ([, id]) => {
    if (id) void fetchCatalog(false);
  },
  { immediate: true },
);

watch(
  () => props.library.indexStatus.value?.running,
  (running, wasRunning) => {
    if (wasRunning && !running && props.library.libraryId.value) {
      void fetchCatalog(false);
    }
  },
);

watch(focusedModel, (hint) => {
  if (hint && models.value.length) resolveFocusedModel(hint);
});

const filteredModels = computed(() => {
  const q = search.value.trim().toLowerCase();
  const terms = q ? q.split(/\s+/).filter(Boolean) : [];
  const k = selectedKind.value;
  const arch = selectedArch.value;
  const sc = scopeFilter.value;

  const list = models.value.filter((m) => {
    if (sc === "installed" && !m.installed) return false;
    if (sc === "used" && m.amount <= 0) return false;
    if (sc === "missing" && (m.installed || m.amount <= 0)) return false;
    if (k && m.kind !== k) return false;
    if (arch && m.baseModel !== arch) return false;
    if (terms.length) {
      for (const term of terms) {
        if (!m._haystack.includes(term)) return false;
      }
    }
    return true;
  });

  const order = sortOrder.value;
  list.sort((a, b) => {
    if (order === "used") {
      if (b.amount !== a.amount) return b.amount - a.amount;
      if (b.totalAmount !== a.totalAmount) return b.totalAmount - a.totalAmount;
      if (Number(b.installed) !== Number(a.installed))
        return Number(b.installed) - Number(a.installed);
      return nameCollator.compare(a.displayName, b.displayName);
    }
    if (order === "modified") {
      const ma = a.fileModified ?? a.lastUsed ?? 0;
      const mb = b.fileModified ?? b.lastUsed ?? 0;
      if (mb !== ma) return mb - ma;
      return nameCollator.compare(a.displayName, b.displayName);
    }
    if (order === "recent") {
      const la = a.lastUsed ?? 0;
      const lb = b.lastUsed ?? 0;
      if (lb !== la) return lb - la;
      return b.amount - a.amount || nameCollator.compare(a.displayName, b.displayName);
    }
    if (order === "size") {
      const sa = a.bytes ?? 0;
      const sb = b.bytes ?? 0;
      if (sb !== sa) return sb - sa;
      return nameCollator.compare(a.displayName, b.displayName);
    }
    return nameCollator.compare(a.displayName, b.displayName) || b.amount - a.amount;
  });

  return list;
});

function coverSources(m: CatalogModel): string[] {
  const sources: string[] = [];
  if ((m.hasPreview || (m.inComfy && !m.onDisk)) && m.comfyFolder && m.filename) {
    const url = modelPreviewUrl(m);
    if (url) sources.push(url);
  }
  if (m.cover) {
    sources.push(mediaUrl("thumbnail", m.cover));
  }
  return sources;
}

function activeCoverUrl(m: CatalogModel): string {
  const stage = failedStage.value[m.identity] ?? 0;
  return coverSources(m)[stage] ?? "";
}

function onCoverError(m: CatalogModel) {
  const current = failedStage.value[m.identity] ?? 0;
  failedStage.value = { ...failedStage.value, [m.identity]: current + 1 };
}

// Virtualized Grid Engine
const browserRef = ref<HTMLElement | null>(null);
const gridRef = ref<HTMLElement | null>(null);
const containerWidth = ref(0);
const isNarrow = ref(false);
const scrollIntoGrid = ref(0);
const visibleEndInGrid = ref(900);

const gap = 14;
const footerHeight = 92;

const columns = computed(() => {
  if (containerWidth.value <= 0) return 4;
  const minWidth = (isNarrow.value ? 148 : 206) * (size.value / 100);
  return Math.max(1, Math.floor((containerWidth.value + gap) / (minWidth + gap)));
});

const columnWidth = computed(() => {
  if (containerWidth.value <= 0) return 216;
  return (containerWidth.value - gap * (columns.value - 1)) / columns.value;
});

const coverHeight = computed(() => Math.round(columnWidth.value * 1.24));
const rowHeight = computed(() => coverHeight.value + footerHeight);
const rowStride = computed(() => rowHeight.value + gap);
const totalRows = computed(() => Math.ceil(filteredModels.value.length / columns.value));
const totalGridHeight = computed(() =>
  totalRows.value > 0 ? totalRows.value * rowHeight.value + (totalRows.value - 1) * gap : 0,
);

const startRow = computed(() => {
  if (containerWidth.value <= 0 || totalRows.value === 0) return 0;
  return Math.max(0, Math.floor(scrollIntoGrid.value / rowStride.value) - 3);
});

const endRow = computed(() => {
  if (containerWidth.value <= 0) return Math.min(totalRows.value, 9);
  return Math.min(totalRows.value, Math.ceil(visibleEndInGrid.value / rowStride.value) + 3);
});

const offsetY = computed(() => startRow.value * rowStride.value);

const visibleCards = computed(() => {
  const slice =
    containerWidth.value <= 0
      ? filteredModels.value.slice(0, 36)
      : filteredModels.value.slice(startRow.value * columns.value, endRow.value * columns.value);
  const stages = failedStage.value;
  return slice.map((model) => ({
    model,
    coverUrl: coverSources(model)[stages[model.identity] ?? 0] ?? "",
  }));
});

let rafId = 0;
function measureViewport() {
  isNarrow.value = window.innerWidth <= 740;
  const el = gridRef.value;
  if (!el) return;
  const rect = el.getBoundingClientRect();
  const vh = window.innerHeight || 900;
  scrollIntoGrid.value = Math.max(0, -rect.top);
  visibleEndInGrid.value = Math.max(vh, vh - rect.top);
}

function scheduleMeasure() {
  if (rafId) return;
  rafId = window.requestAnimationFrame(() => {
    rafId = 0;
    measureViewport();
  });
}

let resizeObserver: ResizeObserver | undefined;

onMounted(() => {
  window.addEventListener("scroll", scheduleMeasure, { passive: true });
  window.addEventListener("resize", scheduleMeasure, { passive: true });
  if (browserRef.value) {
    resizeObserver = new ResizeObserver(([entry]) => {
      if (!entry) return;
      const nextWidth = Math.round(entry.contentRect.width);
      if (nextWidth > 0 && nextWidth !== containerWidth.value) {
        containerWidth.value = nextWidth;
      }
      scheduleMeasure();
    });
    resizeObserver.observe(browserRef.value);
  }
  measureViewport();
});

watch([scopeFilter, search, selectedKind, selectedArch, sortOrder, size], async () => {
  await nextTick();
  scheduleMeasure();
});

onUnmounted(() => {
  catalogController?.abort();
  detailController?.abort();
  resizeObserver?.disconnect();
  window.removeEventListener("scroll", scheduleMeasure);
  window.removeEventListener("resize", scheduleMeasure);
  if (rafId) window.cancelAnimationFrame(rafId);
  clearTimeout(copyTimer);
});

// Inspector Drawer Logic
let detailController: AbortController | undefined;

function openInspector(model: CatalogModel) {
  detailController?.abort();
  const controller = new AbortController();
  detailController = controller;

  activeModel.value = model;
  pairings.value = [];
  safetensors.value = null;
  inventoryCheck.value = null;

  if (!drawer.value?.open) drawer.value?.showModal();

  if (model.amount > 0) {
    pairingsLoading.value = true;
    const href = galleryHref(route.value);
    void api<{ kind: string; name: string; amount: number }[]>(
      "models",
      { href, identity: model.identity },
      controller.signal,
    )
      .then((rows) => {
        if (!controller.signal.aborted) pairings.value = rows;
      })
      .catch(() => {})
      .finally(() => {
        if (!controller.signal.aborted) pairingsLoading.value = false;
      });
  } else {
    pairingsLoading.value = false;
  }

  if (model.comfyFolder && model.filename?.toLowerCase().endsWith(".safetensors")) {
    safetensorsLoading.value = true;
    void api<{ info: SafetensorsInfo | null }>(
      "modelMetadata",
      { comfyFolder: model.comfyFolder, filename: model.filename },
      controller.signal,
    )
      .then((res) => {
        if (!controller.signal.aborted) safetensors.value = res.info;
      })
      .catch(() => {})
      .finally(() => {
        if (!controller.signal.aborted) safetensorsLoading.value = false;
      });
  } else {
    safetensorsLoading.value = false;
  }
}

function closeInspector() {
  detailController?.abort();
  drawer.value?.close();
  activeModel.value = null;
}

async function runInventoryVerify(model: CatalogModel) {
  if (inventoryLoading.value) return;
  inventoryLoading.value = true;
  try {
    inventoryCheck.value = await api("inventory", { identity: model.identity });
  } catch {
    inventoryCheck.value = {
      status: "Unknown",
      reason: "Model reference is not in gallery index.",
    };
  } finally {
    inventoryLoading.value = false;
  }
}

function viewInGallery(model: CatalogModel, entireLibrary = false) {
  closeInspector();
  const baseFilters = entireLibrary
    ? { prompt: "", facets: {}, identity: model.identity }
    : { ...route.value.filters, identity: model.identity };
  show(baseFilters, entireLibrary ? "" : route.value.folder);
}

function filterWithPairing(model: CatalogModel, facetKind: string, facetName: string) {
  if (!["model", "lora", "sampler"].includes(facetKind)) return;
  const key = facetKind as FacetKind;
  const existing = route.value.filters.facets[key] ?? [];
  const nextValues = existing.includes(facetName) ? existing : [...existing, facetName];
  closeInspector();
  show({
    ...route.value.filters,
    identity: model.identity,
    facets: { ...route.value.filters.facets, [key]: nextValues },
  });
}

function promptSyntax(m: CatalogModel) {
  const stem = (m.filename ?? m.name).replace(/\.(?:safetensors|ckpt|pt|pth|bin|gguf)$/i, "");
  const shortStem = stem.split("/").at(-1) || stem;
  if (m.kind === "LoRA") return `<lora:${shortStem}:1.0>`;
  if (m.kind === "Embedding") return `embedding:${shortStem}`;
  return m.filename ?? m.name;
}

function promptSyntaxLabel(m: CatalogModel) {
  if (m.kind === "LoRA") return "Copy LoRA tag";
  if (m.kind === "Embedding") return "Copy embedding tag";
  return "Copy filename";
}

function providerLabel(m: CatalogModel) {
  if (m.provider === "civitai") return "Open on Civitai";
  if (m.provider === "huggingface") return "Open on Hugging Face";
  return "Open model source";
}

function clearModelFilters() {
  scopeFilter.value = "all";
  search.value = "";
  selectedKind.value = "";
  selectedArch.value = "";
}

const groupedPairings = computed(() => {
  const modelsList = pairings.value.filter((p) => p.kind === "model");
  const lorasList = pairings.value.filter((p) => p.kind === "lora");
  const samplersList = pairings.value.filter((p) => p.kind === "sampler");
  return [
    { key: "model", title: "Paired models", items: modelsList },
    { key: "lora", title: "Paired LoRAs", items: lorasList },
    { key: "sampler", title: "Common samplers", items: samplersList },
  ].filter((g) => g.items.length > 0);
});
</script>

<template>
  <section ref="browserRef" class="model-browser" aria-label="Model browser">
    <div class="model-status-bar">
      <div class="model-scope-tabs" role="group" aria-label="Model catalog scope">
        <button
          type="button"
          class="btn btn-sm"
          :aria-pressed="scopeFilter === 'all'"
          @click="scopeFilter = 'all'"
        >
          All <span class="model-tab-count">{{ counts.all.toLocaleString() }}</span>
        </button>
        <button
          type="button"
          class="btn btn-sm"
          :aria-pressed="scopeFilter === 'installed'"
          @click="scopeFilter = 'installed'"
        >
          Installed <span class="model-tab-count">{{ counts.installed.toLocaleString() }}</span>
        </button>
        <button
          v-if="isScoped"
          type="button"
          class="btn btn-sm"
          :aria-pressed="scopeFilter === 'used'"
          @click="scopeFilter = 'used'"
        >
          {{ scopedTabLabel }}
          <span class="model-tab-count">{{ counts.used.toLocaleString() }}</span>
        </button>
        <button
          v-if="counts.missing > 0 || scopeFilter === 'missing'"
          type="button"
          class="btn btn-sm"
          :aria-pressed="scopeFilter === 'missing'"
          @click="scopeFilter = 'missing'"
        >
          Missing
          <span class="model-tab-count is-missing">{{ counts.missing.toLocaleString() }}</span>
        </button>
      </div>

      <div class="model-comfy-bar">
        <span
          v-if="comfy.configured"
          class="comfy-pill"
          :class="{ 'is-online': comfy.online, 'is-offline': !comfy.online }"
          :title="comfy.url ?? undefined"
        >
          <span class="comfy-dot" aria-hidden="true"></span>
          <span>{{ comfySummary }}</span>
        </span>
        <button
          type="button"
          class="btn btn-sm"
          :disabled="rescanning || loading"
          @click="fetchCatalog(true)"
        >
          <RefreshCw :size="14" :class="{ 'animate-spin': rescanning }" aria-hidden="true" />
          <span>{{ rescanning ? "Scanning…" : "Rescan models" }}</span>
        </button>
      </div>
    </div>

    <div class="model-toolbar">
      <div class="model-search-box">
        <Search :size="15" class="model-search-icon" aria-hidden="true" />
        <input
          v-model="search"
          type="search"
          placeholder="Search model, filename, trigger word, architecture or hash…"
          aria-label="Search models"
        />
        <button
          v-if="search"
          type="button"
          class="btn btn-ghost btn-xs btn-square model-search-clear"
          aria-label="Clear model search"
          @click="search = ''"
        >
          <X :size="14" />
        </button>
      </div>

      <select v-model="selectedKind" class="model-select" aria-label="Filter by model kind">
        <option value="">All kinds</option>
        <option v-for="k in kinds" :key="k" :value="k">{{ k }}</option>
      </select>

      <select
        v-if="architectures.length"
        v-model="selectedArch"
        class="model-select"
        aria-label="Filter by base architecture"
      >
        <option value="">All architectures</option>
        <option v-for="arch in architectures" :key="arch" :value="arch">{{ arch }}</option>
      </select>

      <select v-model="sortOrder" class="model-select" aria-label="Sort models">
        <option value="used">Sort: Most used</option>
        <option value="modified">Sort: File modified</option>
        <option value="recent">Sort: Latest generation</option>
        <option value="name">Sort: Name (A–Z)</option>
        <option value="size">Sort: File size</option>
      </select>

      <span class="model-match-count">
        {{ filteredModels.length.toLocaleString() }}
        {{ filteredModels.length === 1 ? "model" : "models" }}
      </span>
    </div>

    <div v-if="loading" class="notice" role="status">
      <span class="loading loading-spinner loading-sm" aria-hidden="true"></span>
      Scanning model catalog…
    </div>

    <div v-else-if="loadError" class="notice" role="alert">
      <TriangleAlert :size="23" />
      <h2>{{ loadError }}</h2>
      <button type="button" class="btn btn-sm" @click="fetchCatalog(true)">Try again</button>
    </div>

    <div v-else-if="!filteredModels.length" class="notice">
      <Boxes :size="28" />
      <h2>No matching models</h2>
      <p v-if="props.library.indexStatus.value?.running">
        Gallery metadata is still indexing in the background. Installed disk models appear right
        away.
      </p>
      <p v-else>Adjust the scope, architecture, or search terms to explore other models.</p>
      <button
        v-if="scopeFilter !== 'all' || search || selectedKind || selectedArch"
        type="button"
        class="btn btn-sm"
        @click="clearModelFilters"
      >
        Reset model filters
      </button>
    </div>

    <div
      v-else
      ref="gridRef"
      class="model-virtual-viewport"
      :style="containerWidth > 0 ? { height: `${totalGridHeight}px` } : undefined"
    >
      <div
        class="model-virtual-slice"
        :style="
          containerWidth > 0
            ? {
                transform: `translateY(${offsetY}px)`,
                gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
                gap: `${gap}px`,
              }
            : undefined
        "
      >
        <article
          v-for="{ model: m, coverUrl } in visibleCards"
          :key="m.identity"
          class="model-card"
          :class="{
            'is-missing': !m.installed,
            'is-active': route.filters.identity === m.identity,
          }"
        >
          <button
            type="button"
            class="model-card-trigger"
            :aria-label="`Inspect ${m.displayName}`"
            @click="openInspector(m)"
          >
            <div
              class="model-card-cover"
              :style="containerWidth > 0 ? { height: `${coverHeight}px` } : undefined"
            >
              <img
                v-if="coverUrl"
                :src="coverUrl"
                alt=""
                loading="lazy"
                decoding="async"
                @error="onCoverError(m)"
              />
              <div v-else class="model-card-placeholder" aria-hidden="true">
                <Boxes :size="28" />
                <span>{{ m.baseModel || m.kind }}</span>
              </div>

              <div class="model-card-badges-top">
                <span class="model-badge">{{ m.kind }}</span>
                <span v-if="m.baseModel" class="model-badge is-arch">{{ m.baseModel }}</span>
              </div>

              <span v-if="!m.installed" class="model-status-pill is-missing">Missing</span>
              <span
                v-else-if="m.inComfy"
                class="model-status-pill is-comfy"
                title="Recognized by live ComfyUI server"
                >ComfyUI</span
              >
            </div>

            <div class="model-card-body">
              <div class="model-card-heading">
                <strong class="model-card-title" :title="m.displayName">{{ m.displayName }}</strong>
                <span v-if="m.version" class="model-card-version">{{ m.version }}</span>
              </div>
              <p class="model-card-sub" :title="m.filename ?? m.name">
                {{ m.filename ?? m.name }}
              </p>
              <div class="model-card-meta-row">
                <span v-if="m.triggers.length" class="model-meta-chip">
                  <Sparkles :size="11" aria-hidden="true" />
                  {{ m.triggers.length }} {{ m.triggers.length === 1 ? "trigger" : "triggers" }}
                </span>
                <span v-else-if="m.bytes" class="model-meta-chip">{{ formatBytes(m.bytes) }}</span>
                <span v-else-if="m.hash" class="model-meta-chip font-mono">{{ m.hash }}</span>
              </div>
            </div>
          </button>

          <button
            v-if="m.amount > 0"
            type="button"
            class="model-card-count-btn"
            :aria-label="`View ${m.amount} items using ${m.displayName}`"
            :title="`Filter gallery to ${m.amount} items`"
            @click.stop="viewInGallery(m)"
          >
            <Images :size="12" aria-hidden="true" />
            <span>{{ m.amount.toLocaleString() }}</span>
          </button>
          <span
            v-else-if="m.totalAmount > 0"
            class="model-card-count-muted"
            :title="`${m.totalAmount} items in entire library`"
          >
            {{ m.totalAmount.toLocaleString() }} in library
          </span>
        </article>
      </div>
    </div>

    <dialog
      ref="drawer"
      class="model-drawer"
      :aria-label="activeModel ? `${activeModel.displayName} details` : 'Model details'"
      @close="activeModel = null"
      @click.self="closeInspector"
    >
      <div v-if="activeModel" class="model-drawer-panel">
        <header class="model-drawer-header">
          <div class="model-drawer-titles">
            <div class="model-drawer-kicker">
              <span class="model-drawer-chip">{{ activeModel.kind }}</span>
              <span v-if="activeModel.baseModel" class="model-drawer-chip is-accent">
                {{ activeModel.baseModel }}
              </span>
              <span v-if="activeModel.version" class="model-drawer-chip">
                {{ activeModel.version }}
              </span>
            </div>
            <h2>{{ activeModel.displayName }}</h2>
          </div>
          <button
            type="button"
            class="btn btn-ghost btn-sm btn-square"
            aria-label="Close model details"
            @click="closeInspector"
          >
            <X :size="18" />
          </button>
        </header>

        <div class="model-drawer-content">
          <div v-if="activeCoverUrl(activeModel)" class="model-drawer-hero">
            <img
              :src="activeCoverUrl(activeModel)"
              :alt="activeModel.displayName"
              @error="onCoverError(activeModel)"
            />
          </div>

          <div class="model-drawer-actions">
            <button
              v-if="activeModel.amount > 0"
              type="button"
              class="btn btn-primary btn-sm"
              @click="viewInGallery(activeModel)"
            >
              <Images :size="15" aria-hidden="true" />
              View {{ activeModel.amount.toLocaleString() }}
              {{ activeModel.amount === 1 ? "item" : "items" }}
            </button>
            <button
              v-else-if="activeModel.totalAmount > 0"
              type="button"
              class="btn btn-primary btn-sm"
              @click="viewInGallery(activeModel, true)"
            >
              <Images :size="15" aria-hidden="true" />
              View {{ activeModel.totalAmount.toLocaleString() }} in entire library
            </button>

            <button
              type="button"
              class="btn btn-sm"
              @click="flashCopy('syntax', promptSyntax(activeModel))"
            >
              <Check v-if="copiedKey === 'syntax'" :size="14" aria-hidden="true" />
              <Copy v-else :size="14" aria-hidden="true" />
              {{ copiedKey === "syntax" ? "Copied" : promptSyntaxLabel(activeModel) }}
            </button>

            <a
              v-if="activeModel.url"
              class="btn btn-sm"
              :href="activeModel.url"
              target="_blank"
              rel="noopener noreferrer"
            >
              <ExternalLink :size="14" aria-hidden="true" />
              {{ providerLabel(activeModel) }}
            </a>
          </div>

          <section class="model-drawer-section" aria-label="Availability and file info">
            <h3>Availability</h3>
            <dl class="detail-list">
              <div>
                <dt>Status</dt>
                <dd class="model-availability-tags">
                  <span v-if="activeModel.onDisk" class="avail-tag is-ok">
                    <HardDrive :size="12" aria-hidden="true" /> On local disk
                  </span>
                  <span v-if="activeModel.inComfy" class="avail-tag is-ok">
                    <Cpu :size="12" aria-hidden="true" /> Ready in ComfyUI
                  </span>
                  <span v-if="!activeModel.installed" class="avail-tag is-missing">
                    Missing from local folders
                  </span>
                </dd>
              </div>
              <div v-if="activeModel.filename || activeModel.name">
                <dt>Path</dt>
                <dd class="font-mono text-xs">
                  {{
                    activeModel.comfyFolder
                      ? `${activeModel.comfyFolder}/${activeModel.filename}`
                      : activeModel.name
                  }}
                </dd>
              </div>
              <div v-if="activeModel.bytes">
                <dt>Size</dt>
                <dd>{{ formatBytes(activeModel.bytes) }}</dd>
              </div>
              <div v-if="activeModel.fileModified">
                <dt>File modified</dt>
                <dd>{{ new Date(activeModel.fileModified).toLocaleDateString() }}</dd>
              </div>
              <div v-if="activeModel.lastUsed">
                <dt>Latest media</dt>
                <dd>
                  {{ new Date(activeModel.lastUsed).toLocaleDateString() }}
                  <template v-if="activeModel.inferred">
                    · {{ activeModel.inferred }} album
                    {{ activeModel.inferred === 1 ? "association" : "associations" }}
                  </template>
                </dd>
              </div>
              <div v-if="activeModel.sha256 || activeModel.hash">
                <dt>Hash</dt>
                <dd class="model-hash-row">
                  <code :title="activeModel.sha256 ?? activeModel.hash ?? undefined">{{
                    activeModel.hash ?? activeModel.sha256?.slice(0, 10).toUpperCase()
                  }}</code>
                  <button
                    type="button"
                    class="btn btn-ghost btn-xs"
                    @click="flashCopy('hash', activeModel.sha256 ?? activeModel.hash ?? '')"
                  >
                    <Check v-if="copiedKey === 'hash'" :size="12" />
                    <Copy v-else :size="12" />
                    {{ copiedKey === "hash" ? "Copied" : activeModel.sha256 ? "SHA-256" : "Copy" }}
                  </button>
                </dd>
              </div>
            </dl>

            <div v-if="!activeModel.installed && activeModel.amount > 0" class="mt-2">
              <button
                type="button"
                class="btn btn-xs"
                :disabled="inventoryLoading"
                @click="runInventoryVerify(activeModel)"
              >
                {{ inventoryLoading ? "Checking…" : "Verify local inventory" }}
              </button>
              <p v-if="inventoryCheck" class="detail-subtle mt-1">
                <strong>{{ inventoryCheck.status }}</strong>
                <template v-if="inventoryCheck.file"> · {{ inventoryCheck.file }}</template>
                · {{ inventoryCheck.reason }}
              </p>
            </div>
          </section>

          <section
            v-if="activeModel.triggers.length"
            class="model-drawer-section"
            aria-label="Trigger words"
          >
            <div class="model-section-head">
              <h3>Trigger words ({{ activeModel.triggers.length }})</h3>
              <button
                type="button"
                class="btn btn-ghost btn-xs"
                @click="flashCopy('all-triggers', activeModel.triggers.join(', '))"
              >
                <Check v-if="copiedKey === 'all-triggers'" :size="13" />
                <Copy v-else :size="13" />
                {{ copiedKey === "all-triggers" ? "Copied all" : "Copy all" }}
              </button>
            </div>
            <div class="trigger-chip-list">
              <button
                v-for="word in activeModel.triggers"
                :key="word"
                type="button"
                class="trigger-chip"
                :title="`Copy '${word}'`"
                @click="flashCopy(`trig:${word}`, word)"
              >
                <span>{{ word }}</span>
                <Check v-if="copiedKey === `trig:${word}`" :size="12" aria-hidden="true" />
                <Copy v-else :size="11" aria-hidden="true" />
              </button>
            </div>
          </section>

          <section v-if="activeModel.notes || activeModel.tags.length" class="model-drawer-section">
            <h3>Notes &amp; tags</h3>
            <div v-if="activeModel.tags.length" class="trigger-chip-list mb-2">
              <span v-for="t in activeModel.tags" :key="t" class="tag-pill">{{ t }}</span>
            </div>
            <p v-if="activeModel.notes" class="model-notes">{{ activeModel.notes }}</p>
          </section>

          <section
            v-if="safetensorsLoading || safetensors"
            class="model-drawer-section"
            aria-label="Safetensors training metadata"
          >
            <div class="model-section-head">
              <h3><FileCode2 :size="14" aria-hidden="true" /> Safetensors metadata</h3>
              <span v-if="safetensors" class="detail-source">
                {{ safetensors.source === "comfy" ? "ComfyUI API" : "Local header" }}
              </span>
            </div>
            <p v-if="safetensorsLoading" class="detail-subtle">Reading safetensors header…</p>
            <template v-else-if="safetensors">
              <dl class="detail-list">
                <div v-if="safetensors.architecture">
                  <dt>Architecture</dt>
                  <dd>{{ safetensors.architecture }}</dd>
                </div>
                <div v-if="safetensors.rank || safetensors.alpha">
                  <dt>Network rank / alpha</dt>
                  <dd>dim {{ safetensors.rank ?? "—" }} · alpha {{ safetensors.alpha ?? "—" }}</dd>
                </div>
                <div v-if="safetensors.resolution">
                  <dt>Resolution</dt>
                  <dd>{{ safetensors.resolution }}</dd>
                </div>
                <div v-if="safetensors.precision">
                  <dt>Precision</dt>
                  <dd>{{ safetensors.precision }}</dd>
                </div>
                <div v-if="safetensors.steps || safetensors.epochs">
                  <dt>Training</dt>
                  <dd>
                    {{
                      [
                        safetensors.steps && `${safetensors.steps} steps`,
                        safetensors.epochs && `${safetensors.epochs} epochs`,
                        safetensors.trainImages && `${safetensors.trainImages} images`,
                      ]
                        .filter(Boolean)
                        .join(" · ")
                    }}
                  </dd>
                </div>
                <div v-if="safetensors.software">
                  <dt>Trainer</dt>
                  <dd>{{ safetensors.software }}</dd>
                </div>
                <div v-if="safetensors.autoV3Hash">
                  <dt>AutoV3 hash</dt>
                  <dd class="font-mono text-xs">{{ safetensors.autoV3Hash.slice(0, 12) }}</dd>
                </div>
              </dl>

              <div v-if="safetensors.topTags.length" class="mt-3">
                <h4>Top training tags</h4>
                <div class="trigger-chip-list mt-1">
                  <button
                    v-for="entry in safetensors.topTags"
                    :key="entry.tag"
                    type="button"
                    class="trigger-chip"
                    :title="`Copy '${entry.tag}' (${entry.count} training occurrences)`"
                    @click="flashCopy(`stag:${entry.tag}`, entry.tag)"
                  >
                    <span>{{ entry.tag }}</span>
                    <span class="tag-freq">{{ entry.count }}</span>
                    <Check v-if="copiedKey === `stag:${entry.tag}`" :size="11" />
                  </button>
                </div>
              </div>

              <details v-if="Object.keys(safetensors.raw).length" class="model-raw-disclosure">
                <summary>
                  Raw header fields ({{ Object.keys(safetensors.raw).length }})
                  <ChevronDown :size="15" aria-hidden="true" />
                </summary>
                <dl class="detail-list mt-2">
                  <div v-for="(val, key) in safetensors.raw" :key="key">
                    <dt class="font-mono text-xs">{{ key }}</dt>
                    <dd class="font-mono text-xs">{{ val }}</dd>
                  </div>
                </dl>
              </details>
            </template>
          </section>

          <section
            v-if="pairingsLoading || groupedPairings.length"
            class="model-drawer-section"
            aria-label="Gallery pairings"
          >
            <h3><Layers :size="14" aria-hidden="true" /> Used together in gallery</h3>
            <p v-if="pairingsLoading" class="detail-subtle">Loading gallery statistics…</p>
            <div v-for="group in groupedPairings" :key="group.key" class="pairing-group">
              <h4>{{ group.title }}</h4>
              <div class="pairing-list">
                <button
                  v-for="p in group.items"
                  :key="p.kind + p.name"
                  type="button"
                  class="pairing-pill"
                  :title="`Filter gallery by ${activeModel.displayName} + ${p.name}`"
                  @click="filterWithPairing(activeModel, p.kind, p.name)"
                >
                  <span class="pairing-name">{{ p.name }}</span>
                  <span class="pairing-count">{{ p.amount }} / {{ activeModel.amount }}</span>
                </button>
              </div>
            </div>
          </section>
        </div>
      </div>
    </dialog>
  </section>
</template>
