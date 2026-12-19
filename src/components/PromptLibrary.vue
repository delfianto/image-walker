<script setup lang="ts">
import {
  BookOpen,
  Check,
  Copy,
  Download,
  ExternalLink,
  FileJson,
  Images,
  Search,
  Trash2,
  X,
} from "@lucide/vue";
import { computed, onMounted, onUnmounted, ref, watch } from "vue";
import { mediaUrl, type GalleryItem, type GenerationDetails } from "../../shared/library";
import type { Library } from "../library";
import { useNavigation } from "../navigation";
import { settingsText } from "../settings";
import { useWorkspace } from "../workspace";

type Entry = {
  id: string;
  title: string;
  tags: string;
  notes: string;
  item: GalleryItem | null;
  copied: number;
  created?: number;
  promptPreview?: string;
  fullPrompt?: string;
  modelName?: string | null;
};
type Snapshot = { settings: GenerationDetails; workflow: string | null };

const props = defineProps<{ library?: Library; modal?: boolean }>();
const { targets, run, api, source, panel, route } = useWorkspace();
const { navigate } = useNavigation();

const targetItem = computed(() => (props.modal ? targets.value[0] : undefined));

const title = ref("");
const notes = ref("");
const tags = ref("");
const q = ref("");
const tag = ref("");
const pageSize = 36;

const rows = ref<Entry[]>([]);
const offset = ref(0);
const loadingList = ref(false);
const draft = ref<GenerationDetails>();
const active = ref<Entry>();
const snapshot = ref<Snapshot>();
const copyWorkflow = ref(false);
const message = ref("");
const copiedKey = ref("");
const drawer = ref<HTMLDialogElement | null>(null);
let copyTimer: ReturnType<typeof setTimeout> | undefined;
let searchTimer: ReturnType<typeof setTimeout> | undefined;

const choices = ref({ positive: -1, negative: -1, textInputs: -1, pass: -1 });
const labels = ["positive", "negative", "textInputs", "pass"] as const;

function options(key: (typeof labels)[number]) {
  return key === "pass" ? draft.value?.passes.map((p) => p.label) : draft.value?.[key];
}

const previewText = computed(() => {
  const g = draft.value;
  if (!g) return "";
  const pick = <T>(list: T[], i: number) => (i < 0 ? list : [list[i]]);
  return settingsText({
    ...g,
    positive: pick(g.positive, choices.value.positive),
    negative: pick(g.negative, choices.value.negative),
    textInputs: pick(g.textInputs, choices.value.textInputs),
    passes: pick(g.passes, choices.value.pass),
  });
});

function parseTags(raw: string): string[] {
  try {
    const list = JSON.parse(raw);
    return Array.isArray(list) ? list.filter((v): v is string => typeof v === "string") : [];
  } catch {
    return [];
  }
}

const discoveredTags = computed(() => {
  const set = new Set<string>();
  for (const row of rows.value) {
    for (const t of parseTags(row.tags)) set.add(t);
  }
  return [...set].sort((a, b) => a.localeCompare(b));
});

async function load(page = 0) {
  if (!props.modal && props.library && !props.library.libraryId.value) return;
  loadingList.value = true;
  offset.value = page;
  try {
    rows.value = await api<Entry[]>("listPrompts", {
      q: q.value,
      tag: tag.value,
      offset: page,
      limit: pageSize,
    });
  } finally {
    loadingList.value = false;
  }
}

onMounted(() => {
  if (props.modal && targetItem.value) {
    title.value = targetItem.value.name;
    notes.value = "";
    tags.value = "";
    message.value = "";
    void run(async () => {
      const response = await fetch(mediaUrl("details", targetItem.value!));
      if (!response.ok) throw new Error("Could not read prompt. Reopen the preview.");
      draft.value = (await response.json()).generation;
    });
  } else if (!props.modal && props.library?.libraryId.value) {
    void load(0);
  }
});

watch(
  () => props.library?.libraryId.value,
  (id) => {
    if (!props.modal && id) void load(0);
  },
);

watch([q, tag], () => {
  if (props.modal) return;
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    void load(0);
  }, 180);
});

onUnmounted(() => {
  clearTimeout(copyTimer);
  clearTimeout(searchTimer);
});

function save() {
  void run(async () => {
    const isCreate = Boolean(draft.value);
    await api(active.value ? "editPrompt" : "savePrompt", {
      key: active.value?.id,
      title: title.value,
      notes: notes.value,
      tags: tags.value,
      copy: copyWorkflow.value,
      ...choices.value,
      item: targetItem.value && {
        path: targetItem.value.path,
        revision: targetItem.value.revision,
      },
    });
    message.value = isCreate ? "Saved to prompt library." : "Changes saved.";
    if (props.modal) {
      draft.value = undefined;
    } else {
      await load(offset.value);
      if (active.value) {
        const refreshed = rows.value.find((r) => r.id === active.value?.id);
        if (refreshed) active.value = refreshed;
      }
    }
  });
}

function openEntry(entry: Entry) {
  void run(async () => {
    snapshot.value = await api<Snapshot>("readPrompt", { key: entry.id });
    active.value = entry;
    title.value = entry.title;
    tags.value = parseTags(entry.tags).join(", ");
    notes.value = entry.notes;
    message.value = "";
    if (!drawer.value?.open) drawer.value?.showModal();
  });
}

function closeDrawer() {
  drawer.value?.close();
  active.value = undefined;
  snapshot.value = undefined;
  message.value = "";
}

function flashCopy(key: string, value: string) {
  if (!value) return;
  void navigator.clipboard
    .writeText(value)
    .then(() => {
      copiedKey.value = key;
      clearTimeout(copyTimer);
      copyTimer = setTimeout(() => {
        if (copiedKey.value === key) copiedKey.value = "";
      }, 1500);
    })
    .catch(() => {
      message.value = "Clipboard unavailable. Select the text directly to copy it.";
    });
}

function downloadWorkflow(raw: string, entryTitle?: string) {
  const safe = (entryTitle || "workflow").replace(/[^a-z0-9_-]+/gi, "-").replace(/^-+|-+$/g, "");
  const url = URL.createObjectURL(new Blob([raw], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `${safe || "workflow"}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function removeEntry() {
  if (
    !active.value ||
    !confirm("Delete this saved entry and its workflow copy? Original media will stay on disk.")
  )
    return;
  void run(async () => {
    await api("deletePrompt", { key: active.value?.id });
    closeDrawer();
    await load(offset.value);
  });
}

function jumpToPromptsPage() {
  panel.value = "";
  document.querySelector<HTMLButtonElement>(".preview-close")?.click();
  navigate(route.value.folder, "prompts", route.value.filters);
}
</script>

<template>
  <!-- Quick Save Modal Mode (triggered from inside an open image preview) -->
  <template v-if="modal">
    <p>
      Shared with everyone using this library. Notes and tags stay separate from original media.
    </p>
    <template v-if="draft">
      <label>Title <input v-model="title" maxlength="160" /></label>
      <textarea v-model="notes" placeholder="Notes" aria-label="Notes" maxlength="8000" />
      <input v-model="tags" placeholder="Comma-separated tags" aria-label="Prompt tags" />
      <template v-for="key in labels" :key="key">
        <label v-if="(options(key)?.length ?? 0) > 1"
          >{{ key }}
          <select v-model="choices[key]">
            <option :value="-1">All</option>
            <option v-for="(value, i) in options(key)" :key="i" :value="i">
              {{ i + 1 }} · {{ value.slice(0, 60) }}
            </option>
          </select></label
        >
      </template>
      <label v-if="draft.workflow">
        <input v-model="copyWorkflow" type="checkbox" /> Save a separate copy of the editable
        workflow
      </label>
      <p v-else>No editable workflow to copy.</p>
      <pre class="prompt-pre">{{ previewText }}</pre>
      <div class="tool-row">
        <button type="button" class="btn btn-primary btn-sm" @click="save">Save snapshot</button>
        <button type="button" class="btn btn-ghost btn-sm" @click="jumpToPromptsPage">
          Open Prompts library
        </button>
      </div>
    </template>
    <div v-else class="tool-row">
      <p role="status">{{ message || "Loading prompt metadata…" }}</p>
      <button
        v-if="message"
        type="button"
        class="btn btn-primary btn-sm"
        @click="jumpToPromptsPage"
      >
        Browse Prompts page
      </button>
    </div>
  </template>

  <!-- Full-Page Visual Prompt Library -->
  <section v-else class="prompt-page" aria-label="Prompt library">
    <div class="model-toolbar">
      <div class="model-search-box">
        <Search :size="15" class="model-search-icon" aria-hidden="true" />
        <input
          v-model="q"
          type="search"
          placeholder="Search saved prompts, notes, models or settings…"
          aria-label="Search saved prompts"
        />
        <button
          v-if="q"
          type="button"
          class="btn btn-ghost btn-xs btn-square model-search-clear"
          aria-label="Clear prompt search"
          @click="q = ''"
        >
          <X :size="14" />
        </button>
      </div>

      <select
        v-if="discoveredTags.length || tag"
        v-model="tag"
        class="model-select"
        aria-label="Filter by tag"
      >
        <option value="">All tags</option>
        <option v-if="tag && !discoveredTags.includes(tag)" :value="tag">{{ tag }}</option>
        <option v-for="t in discoveredTags" :key="t" :value="t">{{ t }}</option>
      </select>

      <span class="model-match-count">
        Shared across this library ·
        {{ rows.slice(0, pageSize).length }}
        {{ rows.slice(0, pageSize).length === 1 ? "entry" : "entries" }} shown
      </span>
    </div>

    <div v-if="loadingList && !rows.length" class="notice" role="status">
      <span class="loading loading-spinner loading-sm" aria-hidden="true"></span>
      Loading saved prompts…
    </div>

    <div v-else-if="!rows.length" class="notice">
      <BookOpen :size="28" />
      <h2>{{ q || tag ? "No matching saved prompts" : "No saved prompts yet" }}</h2>
      <p v-if="q || tag">Clear the search or tag filter to see all saved prompt snapshots.</p>
      <p v-else>
        Open any image or video preview and choose <strong>Save prompt</strong> in its generation
        details to build your prompt library.
      </p>
      <button
        v-if="q || tag"
        type="button"
        class="btn btn-sm"
        @click="
          q = '';
          tag = '';
        "
      >
        Clear filters
      </button>
    </div>

    <template v-else>
      <div class="prompt-card-grid">
        <article v-for="entry in rows.slice(0, pageSize)" :key="entry.id" class="prompt-card">
          <button
            type="button"
            class="prompt-card-main"
            :aria-label="`Inspect saved prompt ${entry.title}`"
            @click="openEntry(entry)"
          >
            <div class="prompt-card-cover">
              <img
                v-if="entry.item"
                :src="mediaUrl('thumbnail', entry.item)"
                alt=""
                loading="lazy"
                decoding="async"
              />
              <div v-else class="model-card-placeholder" aria-hidden="true">
                <BookOpen :size="26" />
                <span>Source unavailable</span>
              </div>

              <div class="model-card-badges-top">
                <span v-if="entry.modelName" class="model-badge is-arch">
                  {{ entry.modelName }}
                </span>
                <span v-if="entry.copied" class="model-badge"> Workflow saved </span>
              </div>
            </div>

            <div class="prompt-card-body">
              <div class="prompt-card-title-row">
                <strong class="prompt-card-title" :title="entry.title">{{ entry.title }}</strong>
                <span v-if="entry.created" class="prompt-card-date">
                  {{ new Date(entry.created).toLocaleDateString() }}
                </span>
              </div>

              <p v-if="entry.promptPreview" class="prompt-card-snippet">
                {{ entry.promptPreview }}
              </p>
              <p v-else-if="entry.notes" class="prompt-card-snippet is-notes">
                {{ entry.notes }}
              </p>
              <p v-else class="prompt-card-snippet is-notes">No positive prompt text recorded.</p>

              <div v-if="parseTags(entry.tags).length" class="prompt-card-tags">
                <span v-for="t in parseTags(entry.tags).slice(0, 4)" :key="t" class="tag-pill">
                  {{ t }}
                </span>
              </div>
            </div>
          </button>

          <div class="prompt-card-footer">
            <button
              v-if="entry.fullPrompt"
              type="button"
              class="btn btn-ghost btn-xs"
              @click.stop="flashCopy(`card:${entry.id}`, entry.fullPrompt)"
            >
              <Check v-if="copiedKey === `card:${entry.id}`" :size="13" aria-hidden="true" />
              <Copy v-else :size="13" aria-hidden="true" />
              {{ copiedKey === `card:${entry.id}` ? "Copied" : "Copy prompt" }}
            </button>
            <button
              v-if="entry.item"
              type="button"
              class="btn btn-ghost btn-xs"
              title="Preview original source media"
              @click.stop="source(entry.item)"
            >
              <Images :size="13" aria-hidden="true" />
              Source
            </button>
          </div>
        </article>
      </div>

      <div v-if="offset > 0 || rows.length > pageSize" class="pagination">
        <div class="tool-row">
          <button
            v-if="offset > 0"
            type="button"
            class="btn btn-sm"
            @click="load(Math.max(0, offset - pageSize))"
          >
            Previous
          </button>
          <button
            v-if="rows.length > pageSize"
            type="button"
            class="btn btn-sm"
            @click="load(offset + pageSize)"
          >
            Next
          </button>
        </div>
      </div>
    </template>

    <dialog
      ref="drawer"
      class="model-drawer"
      :aria-label="active ? `${active.title} prompt details` : 'Saved prompt details'"
      @close="
        active = undefined;
        snapshot = undefined;
      "
      @click.self="closeDrawer"
    >
      <div v-if="active && snapshot" class="model-drawer-panel">
        <header class="model-drawer-header">
          <div class="model-drawer-titles">
            <div class="model-drawer-kicker">
              <span class="model-drawer-chip">Saved prompt</span>
              <span v-if="active.copied" class="model-drawer-chip is-accent">Workflow copy</span>
            </div>
            <h2>{{ active.title }}</h2>
          </div>
          <button
            type="button"
            class="btn btn-ghost btn-sm btn-square"
            aria-label="Close prompt details"
            @click="closeDrawer"
          >
            <X :size="18" />
          </button>
        </header>

        <div class="model-drawer-content">
          <div v-if="active.item" class="model-drawer-hero">
            <img :src="mediaUrl('thumbnail', active.item)" :alt="active.title" />
          </div>

          <div class="model-drawer-actions">
            <button
              type="button"
              class="btn btn-primary btn-sm"
              @click="
                flashCopy(
                  'drawer-prompt',
                  (snapshot.settings.positive.length
                    ? snapshot.settings.positive
                    : snapshot.settings.textInputs
                  ).join('\n'),
                )
              "
            >
              <Check v-if="copiedKey === 'drawer-prompt'" :size="14" aria-hidden="true" />
              <Copy v-else :size="14" aria-hidden="true" />
              {{ copiedKey === "drawer-prompt" ? "Copied prompt" : "Copy prompt" }}
            </button>

            <button
              type="button"
              class="btn btn-sm"
              @click="flashCopy('drawer-settings', settingsText(snapshot.settings))"
            >
              <Check v-if="copiedKey === 'drawer-settings'" :size="14" aria-hidden="true" />
              <Copy v-else :size="14" aria-hidden="true" />
              {{ copiedKey === "drawer-settings" ? "Copied settings" : "Copy settings" }}
            </button>

            <button
              v-if="active.item"
              type="button"
              class="btn btn-sm"
              @click="
                closeDrawer();
                source(active.item!);
              "
            >
              <ExternalLink :size="14" aria-hidden="true" /> Open source
            </button>

            <button
              v-if="snapshot.workflow"
              type="button"
              class="btn btn-sm"
              @click="downloadWorkflow(snapshot.workflow, active.title)"
            >
              <Download :size="14" aria-hidden="true" /> Download workflow
            </button>
          </div>

          <p v-if="!active.item" class="detail-subtle">
            Original source media was moved, replaced, or removed. The saved prompt snapshot is
            intact.
          </p>

          <section class="model-drawer-section" aria-label="Generation snapshot">
            <h3><FileJson :size="14" aria-hidden="true" /> Generation snapshot</h3>
            <pre class="prompt-pre">{{ settingsText(snapshot.settings) }}</pre>
          </section>

          <section class="model-drawer-section" aria-label="Edit prompt notes and tags">
            <h3>Edit details</h3>
            <div class="prompt-edit-fields">
              <label>
                <span>Title</span>
                <input v-model="title" maxlength="160" />
              </label>
              <label>
                <span>Tags (comma-separated)</span>
                <input v-model="tags" placeholder="portrait, lighting, krea2" />
              </label>
              <label>
                <span>Notes</span>
                <textarea
                  v-model="notes"
                  placeholder="Notes about weights, seeds or tweaks…"
                  maxlength="8000"
                />
              </label>
              <div class="tool-row">
                <button type="button" class="btn btn-primary btn-sm" @click="save">
                  Save changes
                </button>
                <button type="button" class="btn btn-ghost btn-sm text-error" @click="removeEntry">
                  <Trash2 :size="14" aria-hidden="true" /> Delete entry
                </button>
              </div>
              <p v-if="message" role="status" class="detail-subtle">{{ message }}</p>
            </div>
          </section>
        </div>
      </div>
    </dialog>
  </section>
</template>
