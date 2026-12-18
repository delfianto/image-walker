<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { mediaUrl, type GalleryItem, type GenerationDetails } from "../../shared/library";
import { useWorkspace } from "../workspace";
import { settingsText } from "../settings";
type Entry = {
  id: string;
  title: string;
  tags: string;
  notes: string;
  item: GalleryItem | null;
  copied: number;
};
type Snapshot = { settings: GenerationDetails; workflow: string | null };
const { targets, run, api, source } = useWorkspace();
const item = targets.value[0];
const title = ref(item?.name ?? ""),
  notes = ref(""),
  tags = ref(""),
  q = ref(""),
  tag = ref("");
const rows = ref<Entry[]>([]),
  offset = ref(0),
  draft = ref<GenerationDetails>(),
  active = ref<Entry>(),
  snapshot = ref<Snapshot>();
const copy = ref(false),
  message = ref("");
const choices = ref({ positive: -1, negative: -1, textInputs: -1, pass: -1 });
const labels = ["positive", "negative", "textInputs", "pass"] as const;
function options(key: (typeof labels)[number]) {
  return key === "pass" ? draft.value?.passes.map((p) => p.label) : draft.value?.[key];
}
const preview = computed(() => {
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
async function load(page = 0) {
  offset.value = page;
  rows.value = await api("listPrompts", { q: q.value, tag: tag.value, offset: page });
}
onMounted(() =>
  run(async () => {
    if (item) {
      const response = await fetch(mediaUrl("details", item));
      if (!response.ok) throw new Error("Could not read prompt. Reopen the preview.");
      draft.value = (await response.json()).generation;
    } else await load();
  }),
);
function save() {
  void run(async () => {
    await api(active.value ? "editPrompt" : "savePrompt", {
      key: active.value?.id,
      title: title.value,
      notes: notes.value,
      tags: tags.value,
      copy: copy.value,
      ...choices.value,
      item: item && { path: item.path, revision: item.revision },
    });
    draft.value = active.value = snapshot.value = undefined;
    message.value = "Saved to this library.";
    await load();
  });
}
function read(entry: Entry) {
  void run(async () => {
    snapshot.value = await api("readPrompt", { key: entry.id });
    active.value = entry;
    title.value = entry.title;
    tags.value = JSON.parse(entry.tags).join(", ");
    notes.value = entry.notes;
    message.value = "";
  });
}
async function clipboard(value: string) {
  try {
    await navigator.clipboard.writeText(value);
    message.value = "Copied";
  } catch {
    message.value = "Select the text above to copy it.";
  }
}
function download(raw: string) {
  const url = URL.createObjectURL(new Blob([raw], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "workflow.json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
function remove() {
  if (!confirm("Delete this saved entry and its workflow copy? Original media will stay on disk."))
    return;
  void run(async () => {
    await api("deletePrompt", { key: active.value?.id });
    active.value = snapshot.value = undefined;
    await load();
  });
}
</script>
<template>
  <p>Shared with everyone using this library. Notes and tags stay separate from original media.</p>
  <template v-if="draft || active">
    <label>Title <input v-model="title" maxlength="160" /></label>
    <textarea v-model="notes" placeholder="Notes" aria-label="Notes" maxlength="8000" />
    <input v-model="tags" placeholder="Comma-separated tags" aria-label="Prompt tags" />
    <template v-if="draft">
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
      <label v-if="draft.workflow"
        ><input type="checkbox" v-model="copy" /> Save a separate copy of the editable
        workflow</label
      >
      <p v-else>No editable workflow to copy.</p>
      <pre>{{ preview }}</pre>
    </template>
    <template v-if="snapshot && active">
      <pre>{{ settingsText(snapshot.settings) }}</pre>
      <div class="tool-row">
        <button v-if="active.item" class="btn btn-sm" @click="source(active.item)">
          Open source</button
        ><span v-else>Source unavailable or changed</span>
        <button
          class="btn btn-sm"
          @click="
            clipboard(
              (snapshot.settings.positive.length
                ? snapshot.settings.positive
                : snapshot.settings.textInputs
              ).join('\n'),
            )
          "
        >
          Copy prompt
        </button>
        <button class="btn btn-sm" @click="clipboard(settingsText(snapshot.settings))">
          Copy generation settings
        </button>
        <button class="btn btn-sm" v-if="snapshot.workflow" @click="download(snapshot.workflow)">
          Download workflow
        </button>
        <button class="btn btn-ghost btn-sm text-error" @click="remove">Delete entry</button>
        <button
          class="btn btn-sm"
          @click="
            active = undefined;
            snapshot = undefined;
          "
        >
          Back to prompts
        </button>
      </div>
    </template>
    <button class="btn btn-primary btn-sm" @click="save">
      {{ draft ? "Save snapshot" : "Save changes" }}
    </button>
  </template>
  <template v-else>
    <form class="tool-row" @submit.prevent="run(() => load())">
      <input
        placeholder="Search saved prompts"
        v-model="q"
        aria-label="Search saved prompts"
      /><input placeholder="Tag" v-model="tag" aria-label="Filter by tag" /><button
        class="btn btn-sm btn-primary"
      >
        Search
      </button>
    </form>
    <p v-if="!rows.length">
      No saved prompts here. Choose Save prompt in an image’s generation details.
    </p>
    <div v-for="entry in rows.slice(0, 20)" :key="entry.id" class="tool-row record">
      <img v-if="entry.item" :src="mediaUrl('thumbnail', entry.item)" alt="" loading="lazy" />
      <button class="record-link" @click="read(entry)">{{ entry.title }}</button>
      {{ JSON.parse(entry.tags).join(" · ") }} {{ entry.copied ? " · Workflow saved" : "" }}
    </div>
    <div class="tool-row">
      <button v-if="offset" class="btn btn-sm" @click="run(() => load(offset - 20))">
        Previous</button
      ><button v-if="rows.length > 20" class="btn btn-sm" @click="run(() => load(offset + 20))">
        Next
      </button>
    </div>
  </template>
  <p role="status">{{ message }}</p>
</template>
<style scoped>
pre {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  max-height: 38dvh;
  overflow: auto;
  border: 1px solid var(--line);
  padding: 0.65rem;
  background: var(--color-base-100);
  border-radius: 0.6rem;
}
</style>
